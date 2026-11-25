/*
From Uiverse.io by JaydipPrajapati1910 - https://uiverse.io/JaydipPrajapati1910/heavy-crab-98
MIT License, Copyright (c) JaydipPrajapati1910 (Jaydip Prajapati)
*/
export default function LoadingDots({ label, className = "" }: { label?: string; className?: string }) {
  return (
    <span className={`senapharm-uiverse-loader-wrap ${className}`} role="status" aria-label={label || "Memuat"}>
      <span className="senapharm-uiverse-loader" aria-hidden="true">
        <span /><span /><span /><span /><span />
      </span>
      {label && <span className="senapharm-loader-label">{label}</span>}
    </span>
  );
}
