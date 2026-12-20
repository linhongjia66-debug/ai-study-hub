import type { Metadata } from "next";
import { Suspense } from "react";
import { ParentApp } from "@/components/ParentApp";
import "./parent-report.css";

export const metadata: Metadata = {
  title: "家长学情周报 · 析点 · Dot",
  description: "免注册输入 8 位查看码查看孩子学习节律、大白话薄弱诊断、一键打印本周错题重做卷并发送正向鼓励。",
};

export default function ParentPage() {
  return (
    <Suspense
      fallback={
        <div className="loading-screen">
          <p>正在打开家长陪伴周报…</p>
        </div>
      }
    >
      <ParentApp />
    </Suspense>
  );
}
