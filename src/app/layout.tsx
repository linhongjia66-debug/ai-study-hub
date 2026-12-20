import type { Metadata, Viewport } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";
import { SplashIntro } from "@/components/SplashIntro";

const SPLASH_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("study_hub_theme");if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;}var q=new URLSearchParams(location.search);var force=q.get("splash")==="1";var sw=q.get("switch")==="1";var rm=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;var seen=sessionStorage.getItem("xidian_dot_splash_seen_v1")==="1";if(force||(!sw&&!rm&&!seen)){document.documentElement.dataset.splashPending="1";}}catch(e){}})();`;

export const metadata: Metadata = {
  title: "析点 · Dot — 高中 AI 错题学习台",
  description: "析点 · Dot：拍题搜题自动沉淀错题、艾宾浩斯间隔刷卡复盘、可打印错题重做卷、AI 举一反三与双模式导师辅导。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SPLASH_BOOT_SCRIPT }} />
      </head>
      <body>
        <SplashIntro />
        {children}
      </body>
    </html>
  );
}
