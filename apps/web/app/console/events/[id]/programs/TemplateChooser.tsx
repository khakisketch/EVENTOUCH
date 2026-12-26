"use client";

// 프로그램 만들기: choose a template, then the existing flow for that type
// opens. Module types open the existing create dialog with the type
// preselected; draw types open their existing settings on the draws screen.
// Only types that exist today get a tile.

import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ProductLink from "../../../../ui/ProductLink";
import { EVENT_TEMPLATES, TEMPLATE_GROUPS, templateProgramKind, type EventTemplate } from "../../../../../lib/participation-events";
import ProgramTypeIcon from "./ProgramIcons";
import styles from "./programs.module.css";

type Props = {
  eventId: string;
  closeHref: (target: string) => string;
  /** 행사 설정 > 사용 기능, where a switched-off type is turned on. */
  settingsHref: string;
  /** Types switched off in 행사 설정; their module tiles are disabled with the reason. */
  isTypeEnabled: (type: string) => boolean;
  /** Draw-side tiles need the draw/poll feature on and permission to write draws. */
  isDrawEnabled: (featureKey: "draw" | "poll") => boolean;
  disabled: boolean;
  onPickModule: (type: string) => void;
  /** A kind screen (`/programs/{kind}`, v1.2) offers only the templates of its kind; the all-kinds list offers every one. */
  kind?: string;
};

function drawFeatureKey(template: EventTemplate): "draw" | "poll" {
  return template.id === "vote" ? "poll" : "draw";
}

/** Where a draw-side template leads (the draws screen); module templates open the create dialog instead. */
export function templateDrawPath(template: EventTemplate, eventId: string): string {
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  if (template.action === "module") return `${base}/programs`;
  return template.id === "vote" ? `${base}/draws/vote` : `${base}/draws${template.query ? `?${template.query}` : ""}${template.hash}`;
}

export function templateFeatureKey(template: EventTemplate): "draw" | "poll" {
  return drawFeatureKey(template);
}

export function TemplateGroups({ eventId, closeHref, settingsHref, isTypeEnabled, isDrawEnabled, disabled, onPickModule, kind }: Props) {
  const templates = EVENT_TEMPLATES.filter((template) => !kind || templateProgramKind(template) === kind);
  return (
    <div className={styles.templateGroups}>
      {TEMPLATE_GROUPS.filter((group) => templates.some((template) => template.group === group.key)).map((group) => (
        <section key={group.key} className={styles.templateGroup} aria-labelledby={`template-group-${group.key}`}>
          <h3 className={styles.templateGroupTitle} id={`template-group-${group.key}`}>{group.label}<span>{group.hint}</span></h3>
          <ul>
            {templates.filter((template) => template.group === group.key).map((template) => {
              const off = template.action === "module" ? !isTypeEnabled(template.moduleType) : !isDrawEnabled(drawFeatureKey(template));
              const body = (
                <>
                  <ProgramTypeIcon type={template.icon} />
                  <span className={styles.templateText}>
                    <b>{template.label}</b>
                    <span>{off ? "행사 설정에서 이 기능을 켜면 만들 수 있습니다." : template.description}</span>
                    {off ? <ProductLink variant="ghost" className={styles.templateEnable} href={settingsHref}>기능 켜기</ProductLink> : null}
                  </span>
                </>
              );
              return (
                <li key={template.id}>
                  {template.action === "module" && off ? (
                    <span className={`${styles.templateTile} ${styles.templateTileOff}`} aria-disabled="true" data-template={template.id}>{body}</span>
                  ) : template.action === "module" ? (
                    <button type="button" className={styles.templateTile} disabled={disabled} data-template={template.id} onClick={() => onPickModule(template.moduleType)}>{body}</button>
                  ) : off ? (
                    <span className={`${styles.templateTile} ${styles.templateTileOff}`} aria-disabled="true" data-template={template.id}>{body}</span>
                  ) : (
                    <ProductLink className={styles.templateTile} data-template={template.id}
                      href={closeHref(template.id === "vote" ? `/console/events/${encodeURIComponent(eventId)}/draws/vote` : `/console/events/${encodeURIComponent(eventId)}/draws${template.query ? `?${template.query}` : ""}${template.hash}`)}>{body}</ProductLink>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className={styles.templateNote}>새 템플릿이 준비되면 이 목록에 추가됩니다.</p>
    </div>
  );
}

export default function TemplateChooser(props: Props & { onClose: () => void }) {
  return (
    <ConsoleDialog title="이벤트 만들기" titleId="template-dialog-title" wide stickyChrome onClose={props.onClose}
      description="어떻게 참여할지 선택하세요. 다음 단계에서 제목과 내용을 정합니다.">
      <TemplateGroups {...props} />
    </ConsoleDialog>
  );
}
