import type { Metadata, Viewport } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "高中 AI 错题学习台 · 拍照识卷 / AI出题 / DeepSeek双模式辅导",
  description: "拍照上传作业试卷自动记错题、AI 举一反三出题、外接 DeepSeek 一步一步教与一键解答双模式辅导。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("study_hub_theme");document.documentElement.dataset.theme=(t==="light"?"light":"dark");}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
