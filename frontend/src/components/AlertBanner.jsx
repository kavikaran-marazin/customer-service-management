import { IconX } from "./Icons.jsx";

export function AlertBanner({
  variant = "error",
  title,
  message,
  duplicates = [],
  onDismiss,
  onNavigateCustomer,
}) {
  if (!message && !title) return null;

  return (
    <div className={`alert alert-${variant}`} role="alert" aria-live="polite">
      <div className="alert-content">
        {title && <div className="alert-title">{title}</div>}
        {message && <div>{message}</div>}
        {duplicates.length > 0 && (
          <ul className="duplicate-list">
            {duplicates.map((dup, idx) => (
              <li key={`${dup.contact_type}-${dup.contact_value}-${idx}`}>
                <strong>{dup.contact_type}</strong>:{" "}
                <span className="mono">{dup.contact_value}</span>
                {Array.isArray(dup.matches) && dup.matches.length > 0 ? (
                  <>
                    {" "}
                    matches existing customer{" "}
                    {dup.matches.map((match, mIdx) => (
                      <span key={match.customer_id}>
                        {mIdx > 0 ? ", " : ""}
                        {onNavigateCustomer ? (
                          <button
                            type="button"
                            className="table-link"
                            onClick={() => onNavigateCustomer(match.customer_id)}
                          >
                            {match.name} ({match.reference})
                          </button>
                        ) : (
                          <span>
                            {match.name} ({match.reference})
                          </span>
                        )}
                      </span>
                    ))}
                  </>
                ) : dup.duplicate_index !== undefined ? (
                  <> (duplicate of contact #{dup.first_index + 1} in this form)</>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          className="alert-close"
          onClick={onDismiss}
          aria-label="Dismiss message"
        >
          <IconX />
        </button>
      )}
    </div>
  );
}
