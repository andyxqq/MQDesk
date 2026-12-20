import { useTranslation } from "react-i18next";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function dismissModal(event: React.MouseEvent<HTMLButtonElement>) {
  const dialog = event.currentTarget.closest("dialog");
  if (!dialog || dialog.classList.contains("closing")) return;
  dialog.classList.add("closing");
  const animation = dialog
    .getAnimations()
    .find((a) => a instanceof CSSAnimation && a.animationName === "dialog-out");
  const finish = () => {
    if (!dialog.isConnected) return;
    dialog.classList.remove("closing");
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  };
  if (animation) animation.finished.then(finish, finish);
  else finish();
}

export function Modal({
  title,
  close,
  className,
  children,
}: {
  title: string;
  close: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button
          className="icon"
          aria-label={t("auto.6c14bd7f6f", { defaultValue: '关闭' })}
          title={t("auto.6c14bd7f6f", { defaultValue: '关闭' })}
          onClick={dismissModal}
        >
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
