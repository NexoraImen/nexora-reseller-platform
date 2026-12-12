import { useEffect, useState } from "react";
import type { SubscriptionPageData } from "./types";
import { resolveTemplateId, TEMPLATE_BY_ID } from "./templates/registry";
import { QrModal } from "./components/QrModal";
import { ObsidianOrbLayout } from "./templates/layouts/ObsidianOrbLayout";
import { AuroraRibbonLayout } from "./templates/layouts/AuroraRibbonLayout";
import { CyberTunnelLayout } from "./templates/layouts/CyberTunnelLayout";
import { PorcelainPrismLayout } from "./templates/layouts/PorcelainPrismLayout";
import { SolarRingLayout } from "./templates/layouts/SolarRingLayout";

export function SubscriptionApp({ data }: { data: SubscriptionPageData }) {
  const templateId = resolveTemplateId(data.template);
  const templateMeta = TEMPLATE_BY_ID[templateId];
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-sub-template", templateId);
    document.title = data.brand || "وضعیت اشتراک";
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", templateMeta.themeColor);
    }
  }, [templateId, templateMeta.themeColor, data.brand]);

  return (
    <div className="sub-page-shell" data-sub-template={templateId}>
      {templateId === "aurora-ribbon" ? (
        <AuroraRibbonLayout data={data} onOpenQr={() => setQrOpen(true)} />
      ) : templateId === "cyber-tunnel" ? (
        <CyberTunnelLayout data={data} onOpenQr={() => setQrOpen(true)} />
      ) : templateId === "porcelain-prism" ? (
        <PorcelainPrismLayout data={data} onOpenQr={() => setQrOpen(true)} />
      ) : templateId === "solar-ring" ? (
        <SolarRingLayout data={data} onOpenQr={() => setQrOpen(true)} />
      ) : (
        <ObsidianOrbLayout data={data} onOpenQr={() => setQrOpen(true)} />
      )}

      <QrModal open={qrOpen} data={data} onClose={() => setQrOpen(false)} />
    </div>
  );
}
