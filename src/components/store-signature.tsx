export function StoreSignature({name, subtitle}: { name: string; subtitle: string }) {
  return (
    <span className="store-signature">
      <span><span className="display">{name}</span><span className="store-subtitle">{subtitle}</span></span>
    </span>
  );
}
