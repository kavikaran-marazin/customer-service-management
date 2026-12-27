import { IconX } from "./Icons.jsx";

export function Modal({ title, children, footer, onClose }) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <h3>{title}</h3>
          {onClose && (
            <button
              type="button"
              className="alert-close"
              onClick={onClose}
              aria-label="Close dialog"
            >
              <IconX />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
