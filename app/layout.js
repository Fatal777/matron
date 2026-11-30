import "./globals.css";

export const metadata = {
  title: "Matron · Spoken shift handover",
  description: "Nurses speak the shift handover. Matron says what was left unsaid.",
};
export const viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
