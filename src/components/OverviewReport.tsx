"use client";

import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Flame,
  Layers,
  PieChart,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { normalizeErrorType } from "@/lib/ai-prompts";
import { ERROR_TYPES, SUBJECTS, type GeneratedQuestion, type MistakeItem } from "@/types/study";

export function OverviewReport({
  mistakes,
  practices,
  onNotify,
}: {
  mistakes: MistakeItem[];
  practices: GeneratedQuestion[];
  onNotify: (msg: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const stats = useMemo(() => {
    const total = mistakes.length;
    const unreviewed = mistakes.filter((m) => m.status === "unreviewed").length;
    const practicing = mistakes.filter((m) => m.status === "practicing").length;
    const mastered = mistakes.filter((m) => m.status === "mastered").length;
    const gradedPractices = practices.filter((p) => p.gradedAt);
    const correctPractices = gradedPractices.filter((p) => p.isCorrect === true).length;

    const bySubject = SUBJECTS.map((subject) => ({
      subject,
      count: mistakes.filter((m) => m.subject === subject).length,
      mastered: mistakes.filter((m) => m.subject === subject && m.status === "mastered").length,
    })).filter((x) => x.count > 0);

    const byErrorType = ERROR_TYPES.map((type) => ({
      type,
      count: mistakes.filter(
        (m) => normalizeErrorType(m.errorType, m.subject) === type
      ).length,
    })).filter((x) => x.count > 0);

    const topicMap = new Map<string, { subject: string; topic: string; count: number; unmastered: number }>();
    for (const m of mistakes) {
      const key = `${m.subject}::${m.topic}`;
      const prev = topicMap.get(key) || {
        subject: m.subject,
        topic: m.topic,
        count: 0,
        unmastered: 0,
      };
      prev.count += 1;
      if (m.status !== "mastered") prev.unmastered += 1;
      topicMap.set(key, prev);
    }
    const topWeakTopics = [...topicMap.values()]
      .sort((a, b) => b.unmastered - a.unmastered || b.count - a.count)
      .slice(0, 6);

    return {
      total,
      unreviewed,
      practicing,
      mastered,
      practiceTotal: practices.length,
      gradedCount: gradedPractices.length,
      correctPractices,
      bySubject,
      byErrorType,
      topWeakTopics,
    };
  }, [mistakes, practices]);

  const maxSubjectCount = Math.max(1, ...stats.bySubject.map((x) => x.count));
  const maxErrorCount = Math.max(1, ...stats.byErrorType.map((x) => x.count));

  function buildWeeklySummary(): string {
    const today = new Date().toLocaleDateString("zh-CN");
    const lines = [
      `【学情阶段简报 · ${today}】`,
      `一、错题归档进度`,
      `- 累计收录错题：${stats.total} 道（待复习 ${stats.unreviewed} 道，巩固中 ${stats.practicing} 道，已独立攻克 ${stats.mastered} 道）`,
      `- AI 变式巩固：已生成 ${stats.practiceTotal} 道，完成批改 ${stats.gradedCount} 道（核对正确 ${stats.correctPractices} 道）`,
      ``,
      `二、各学科错题分布`,
      ...(stats.bySubject.length
        ? stats.bySubject.map((s) => `- ${s.subject}：共 ${s.count} 题（已攻克 ${s.mastered} 题）`)
        : ["- 暂无记录"]),
      ``,
      `三、当前优先巩固知识点`,
      ...(stats.topWeakTopics.length
        ? stats.topWeakTopics
            .slice(0, 4)
            .map((t, i) => `${i + 1}. [${t.subject}] ${t.topic}（共 ${t.count} 题，待攻克 ${t.unmastered} 题）`)
        : ["- 暂无明显集中错题"]),
      ``,
      `四、主要错因线索（精细 9 类拆解）`,
      ...(stats.byErrorType.length
        ? stats.byErrorType.map((e) => `- ${e.type}：${e.count} 次`)
        : ["- 暂无记录"]),
      ``,
      `注：以上数据均来自已上传并记录的作业/练习真实条目，建议隔日对已攻克错题再做一次变式复测。`,
    ];
    return lines.join("\n");
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(buildWeeklySummary());
      setCopied(true);
      onNotify("已复制学情简报，可直接发到微信给家长或老师。");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotify("复制失败，请手动选中下方简报文本复制。");
    }
  }

  return (
    <div className="stack-lg">
      <div className="section-head">
        <span className="meta-muted">基于真实错题与变式练习记录汇总</span>
        <button type="button" className="btn-primary sm" onClick={copySummary}>
          {copied ? <Check size={15} /> : <ClipboardCopy size={15} />}
          {copied ? "已复制简报" : "一键复制学情简报"}
        </button>
      </div>

      <div className="ios-reminders-grid">
        <div className="ios-reminder-tile">
          <div className="ios-reminder-top">
            <span className="ios-reminder-icon blue">
              <Layers size={16} />
            </span>
            <strong className="ios-reminder-num">{stats.total}</strong>
          </div>
          <span className="ios-reminder-label">累计错题</span>
        </div>
        <div className="ios-reminder-tile">
          <div className="ios-reminder-top">
            <span className="ios-reminder-icon orange">
              <Clock size={16} />
            </span>
            <strong className="ios-reminder-num">{stats.unreviewed + stats.practicing}</strong>
          </div>
          <span className="ios-reminder-label">待复习 / 巩固中</span>
        </div>
        <div className="ios-reminder-tile">
          <div className="ios-reminder-top">
            <span className="ios-reminder-icon green">
              <CheckCircle2 size={16} />
            </span>
            <strong className="ios-reminder-num">{stats.mastered}</strong>
          </div>
          <span className="ios-reminder-label">已独立攻克</span>
        </div>
        <div className="ios-reminder-tile">
          <div className="ios-reminder-top">
            <span className="ios-reminder-icon indigo">
              <Sparkles size={16} />
            </span>
            <strong className="ios-reminder-num">
              {stats.correctPractices}/{stats.gradedCount}
            </strong>
          </div>
          <span className="ios-reminder-label">变式题已批改</span>
        </div>
      </div>

      <div className="grid-2">
        <section className="panel stack-md">
          <div className="section-head">
            <h3>
              <PieChart size={18} /> 各学科错题分布
            </h3>
          </div>
          {stats.bySubject.length === 0 ? (
            <p className="meta-muted">暂无学科统计，先去拍题搜题收录几道错题吧。</p>
          ) : (
            <div className="bar-list">
              {stats.bySubject.map((item) => (
                <div key={item.subject} className="bar-row">
                  <div className="bar-label">
                    <strong>{item.subject}</strong>
                    <span className="meta-muted">
                      共 {item.count} 题 · 已攻克 {item.mastered} 题
                    </span>
                  </div>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ width: `${Math.max(8, (item.count / maxSubjectCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel stack-md">
          <div className="section-head">
            <h3>
              <ShieldCheck size={18} /> 错因类型拆解（全学科精细分类）
            </h3>
          </div>
          {stats.byErrorType.length === 0 ? (
            <p className="meta-muted">暂无错因统计。</p>
          ) : (
            <div className="bar-list">
              {stats.byErrorType.map((item) => (
                <div key={item.type} className="bar-row">
                  <div className="bar-label">
                    <strong>{item.type}</strong>
                    <span className="meta-muted">{item.count} 次</span>
                  </div>
                  <div className="bar-track">
                    <div
                      className="bar-fill warn"
                      style={{ width: `${Math.max(8, (item.count / maxErrorCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="panel stack-md">
        <div className="section-head">
          <h3>
            <Flame size={18} /> 优先巩固的高频薄弱知识点
          </h3>
          <span className="meta-muted">按待攻克题数排序</span>
        </div>
        {stats.topWeakTopics.length === 0 ? (
          <p className="meta-muted">当前暂无待巩固知识点。</p>
        ) : (
          <div className="weak-list">
            {stats.topWeakTopics.map((t, i) => (
              <div key={`${t.subject}-${t.topic}`} className="weak-row">
                <span className="weak-rank">{i + 1}</span>
                <div className="weak-info">
                  <strong>{t.topic}</strong>
                  <span className="meta-muted">{t.subject}</span>
                </div>
                <span className={`badge ${t.unmastered > 0 ? "warn" : "ok"}`}>
                  {t.unmastered > 0 ? `待攻克 ${t.unmastered} / ${t.count} 题` : `全部已攻克 (${t.count} 题)`}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel stack-sm">
        <div className="section-head">
          <h3>简报预览（可直接发给家长 / 老师）</h3>
        </div>
        <pre className="report-preview">{buildWeeklySummary()}</pre>
      </section>
    </div>
  );
}
