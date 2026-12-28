import { useId, useState, type ClipboardEvent, type DragEvent } from "react";

type Props = {
  value: string;
  onChange: (next: string) => void;
  id?: string;
  describedBy?: string;
  type?: string;
  disabled?: boolean;
  limit?: number;
};

// Native maxlength can silently remove the last digits of a pasted list.
// Check the transfer before a single-line input can flatten rows or columns.
export function ValueInput({
  value,
  onChange,
  limit = 1024,
  type = "text",
  describedBy,
  ...props
}: Props) {
  const [error, warn] = useState("");
  const errorId = useId();
  const tooLong = `Field unchanged. Enter up to ${limit} characters.`;
  function check(event: ClipboardEvent<HTMLInputElement> | DragEvent<HTMLInputElement>) {
    const data = "clipboardData" in event ? event.clipboardData : event.dataTransfer;
    const text = data.getData("text/plain");
    const { selectionStart, selectionEnd } = event.currentTarget;
    const replaced = (selectionEnd ?? 0) - (selectionStart ?? 0);
    if (!text || /[\t\r\n\u2028\u2029]/.test(text)) {
      event.preventDefault();
      warn("Field unchanged. Paste a single line from one cell.");
    } else if (value.length - replaced + text.length > limit) {
      event.preventDefault();
      warn(tooLong);
    } else warn("");
  }
  return (
    <>
      <input
        {...props}
        type={type}
        value={value}
        autoComplete="off"
        aria-describedby={[describedBy, error && errorId].filter(Boolean).join(" ") || undefined}
        onPaste={check}
        onDrop={check}
        onChange={(event) => {
          const next = event.target.value;
          if (next.length > limit) return warn(tooLong);
          warn("");
          onChange(next);
        }}
      />
      {error && (
        <span id={errorId} role="alert">
          {error}
        </span>
      )}
    </>
  );
}
