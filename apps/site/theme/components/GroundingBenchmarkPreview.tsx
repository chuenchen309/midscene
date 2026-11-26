export function GroundingBenchmarkPreview({ title }: { title: string }) {
  if (!__MIDSCENE_GROUNDING_BRIEF_URL__) return null;

  return (
    <iframe
      src={__MIDSCENE_GROUNDING_BRIEF_URL__}
      title={title}
      loading="lazy"
      style={{
        display: 'block',
        width: 'calc(100% - 15px)',
        height: 'calc(clamp(600px, 80vh, 760px) - 15px)',
        border: '1px solid var(--rp-c-divider, #d8dee8)',
        borderRadius: 8,
      }}
    />
  );
}
