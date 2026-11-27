/** Unread / pending counter as a small yellow tag; reads as "3 unread" to assistive tech. */
export function Unread({ count, label = 'unread', className = '' }: { count: number; label?: string; className?: string }) {
  if (count <= 0) return null;
  return (
    <span className={`unread ${className}`}>
      {count}
      <span className="sr-only"> {label}</span>
    </span>
  );
}
