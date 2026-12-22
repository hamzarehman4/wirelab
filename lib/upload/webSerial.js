/**
 * Web Serial transport for the STK500 programmer: open a port at a baud rate, chunked reads with a
 * timeout, DTR control. Browser only (Chrome / Edge on a computer).
 */

export const webSerialSupported = () => typeof navigator !== "undefined" && "serial" in navigator;

/**
 * @param {SerialPort} port
 * @returns {(baud: number) => Promise<{ write: (b: Uint8Array) => Promise<void>, read: (ms: number) => Promise<Uint8Array | null>, setDTR: (on: boolean) => Promise<void>, close: () => Promise<void> }>}
 */
export function webSerialOpener(port) {
  return async (baud) => {
    try {
      await port.open({ baudRate: baud, bufferSize: 4096 });
    } catch (e) {
      const busy = e?.name === "InvalidStateError" || /already open|failed to open/i.test(String(e?.message));
      const err = new Error(busy ? "That port is in use — disconnect the Serial Monitor, and close the Arduino IDE or other tabs using it." : `Couldn't open the port: ${e?.message || "unknown error"}`);
      err.code = busy ? "PORT_BUSY" : "PORT_OPEN";
      throw err;
    }
    const queue = [];
    let wake = null;
    let ended = false;
    let readError = null;
    const reader = port.readable.getReader();
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value?.length) {
            queue.push(value);
            wake?.();
          }
        }
      } catch (e) {
        readError = e;
      } finally {
        ended = true;
        wake?.();
      }
    })();
    const gone = () => new Error(readError?.message ? `The board disconnected (${readError.message}).` : "The board disconnected.");

    return {
      async write(bytes) {
        const w = port.writable.getWriter();
        try {
          await w.write(bytes);
        } finally {
          w.releaseLock();
        }
      },
      async read(timeoutMs) {
        if (queue.length) return queue.shift();
        if (ended) throw gone();
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            wake = null;
            resolve();
          }, timeoutMs);
          wake = () => {
            clearTimeout(timer);
            wake = null;
            resolve();
          };
        });
        if (queue.length) return queue.shift();
        if (ended) throw gone();
        return null;
      },
      async setDTR(on) {
        await port.setSignals({ dataTerminalReady: on });
      },
      async close() {
        try {
          await reader.cancel();
        } catch {
          /* already closed */
        }
        await pump;
        try {
          reader.releaseLock();
        } catch {
          /* released */
        }
        try {
          await port.close();
        } catch {
          /* already closed */
        }
      }
    };
  };
}
