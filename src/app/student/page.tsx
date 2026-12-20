import type { Metadata } from "next";
import { StudyApp } from "@/components/StudyApp";

export const metadata: Metadata = {
  title: "学生学习台 · 析点 · Dot",
  description: "独立学生端：拍题搜题、艾宾浩斯智能错题本、AI 精准出题与双模式导师问答。",
};

export default function StudentPage() {
  return <StudyApp />;
}
