import "@fontsource-variable/dm-sans";
import "katex/dist/katex.min.css";
import "@xyflow/react/dist/style.css";
import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "StudyGraph — Your learning studio",
  description:
    "A connected, local-first learning workspace with source-grounded tutoring and evidence-based practice.",
};
const themeScript = `try{var t=localStorage.getItem('sg-theme')||'system';document.documentElement.dataset.theme=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t}catch(e){}`;
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
