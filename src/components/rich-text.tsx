/** Renders `inline code` written with backticks. */
export function RichText({ text }: { text: string }) {
  return text.split("`").map((part, position) =>
    position % 2 === 1 ? (
      <code key={position} className="inline-code">
        {part}
      </code>
    ) : (
      part
    ),
  );
}
