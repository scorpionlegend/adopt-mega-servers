import { useApp } from "../state/AppContext";

export function Toast() {
  const { toastMessage } = useApp();
  return (
    <div className={"toast" + (toastMessage ? " is-on" : "")} role="status" aria-live="polite">
      {toastMessage}
    </div>
  );
}
