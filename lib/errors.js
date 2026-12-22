/** An error whose message is safe to show, with the HTTP status to send. */
export class LabError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
