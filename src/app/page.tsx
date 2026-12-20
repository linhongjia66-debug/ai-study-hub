import { Suspense } from "react";
import { PortalGate } from "@/components/PortalGate";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="portal-root">
          <div className="portal-loading">
            <span>正在加载身份验证入口…</span>
          </div>
        </div>
      }
    >
      <PortalGate />
    </Suspense>
  );
}
