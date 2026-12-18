import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import styles from "./source-notice.module.scss";

export interface SourceNoticeProps {
  source: "documents" | "mail";
  caseNumber: string;
  status?: "connected" | "degraded" | "demo";
  provider?: string;
  degradedReason?: string;
}

export function SourceNotice({ source, caseNumber, status = "demo", provider, degradedReason }: SourceNoticeProps) {
  if (status === "degraded") {
    return (
      <div className={`${styles.notice} ${styles.degraded}`} role="status">
        <AlertTriangle size={17} aria-hidden="true" />
        <p>
          <strong>
            {source === "documents" ? "Файловый архив недоступен (режим деградации)" : "Почтовый адаптер недоступен (режим деградации)"}.
          </strong>{" "}
          {degradedReason ?? `Внешний источник для ${caseNumber} не отвечает. Карточка дела и сохранённые привязки работают штатно.`}
        </p>
      </div>
    );
  }

  if (status === "connected") {
    return (
      <div className={`${styles.notice} ${styles.connected}`} role="status">
        <CheckCircle2 size={17} aria-hidden="true" />
        <p>
          <strong>
            {source === "documents" ? `Файловый архив подключён (${provider ?? "local-fs"})` : `Корпоративная почта подключена (${provider ?? "mailpit"})`}.
          </strong>{" "}
          Оригиналы хранятся в исходной системе (SSOT), а в PostgreSQL сохранены только проверенные привязки для {caseNumber}.
        </p>
      </div>
    );
  }

  return (
    <div className={styles.notice}>
      <Info size={17} aria-hidden="true" />
      <p>
        <strong>{source === "documents" ? "Файловый архив пока не подключён" : "Почта пока не подключена"}.</strong>{" "}
        Показаны учебные примеры для {caseNumber}.{" "}
        {source === "documents" ? "Предпросмотр содержит демонстрационный текст." : "Отправка и синхронизация писем пока недоступны."}
      </p>
    </div>
  );
}
