import type { Metadata } from "next";
import { TeacherApp } from "@/components/TeacherApp";

export const metadata: Metadata = {
  title: "教师工作台 · 高中 AI 错题学习台",
  description: "独立教师端：查看学生学情诊断与简报、人工复核批注错题、靶向派发 AI 变式或校内原题。",
};

export default function TeacherPage() {
  return <TeacherApp />;
}
