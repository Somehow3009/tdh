export const ACTION_FEEDBACK_EVENT = "tdh:action-feedback";
export const ACTION_DIALOG_EVENT = "tdh:action-dialog";

export type ActionDialogOptions = {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  placeholder?: string;
  danger?: boolean;
  multiline?: boolean;
  required?: boolean;
};

export type ActionDialogRequest = ActionDialogOptions & {
  id: number;
  kind: "confirm" | "input";
  message: string;
  resolve: (value: boolean | string | null) => void;
};

let dialogSequence = 0;

export function notifyActionComplete(message: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ACTION_FEEDBACK_EVENT, { detail: { message } }));
}

export function confirmAction(message: string, options: ActionDialogOptions = {}): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const detail: ActionDialogRequest = {
      ...options,
      id: ++dialogSequence,
      kind: "confirm",
      message,
      title: options.title ?? "Xác nhận thao tác",
      confirmLabel: options.confirmLabel ?? "Xác nhận",
      cancelLabel: options.cancelLabel ?? "Hủy",
      resolve: (value) => resolve(value === true),
    };
    window.dispatchEvent(new CustomEvent(ACTION_DIALOG_EVENT, { detail }));
  });
}

export function requestTextInput(message: string, options: ActionDialogOptions = {}): Promise<string | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const detail: ActionDialogRequest = {
      ...options,
      id: ++dialogSequence,
      kind: "input",
      message,
      title: options.title ?? "Nhập thông tin",
      confirmLabel: options.confirmLabel ?? "Tiếp tục",
      cancelLabel: options.cancelLabel ?? "Hủy",
      resolve: (value) => resolve(typeof value === "string" ? value : null),
    };
    window.dispatchEvent(new CustomEvent(ACTION_DIALOG_EVENT, { detail }));
  });
}
