import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";

export const metadata = {
  title: "WireLab",
  description: "Build Arduino circuits on a 3D breadboard, write the code, and run it on screen before you wire real parts."
};

export const viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-white text-slate-900">{children}</div>
      </body>
    </html>
  );
}
