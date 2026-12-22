import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
import { THEME_SCRIPT } from "../lib/theme";

export const metadata = {
  title: "WireLab",
  description: "Build Arduino circuits on a 3D breadboard, write the code, and run it on screen before you wire real parts."
};

export const viewport = { width: "device-width", initialScale: 1, themeColor: "#14213c" };

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-surface text-slate-900">{children}</div>
      </body>
    </html>
  );
}
