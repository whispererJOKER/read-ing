/** 将 "1 小时 08 分" 这样的时长拆成不可拆分的片段，便于大号数字在窄屏优雅换行 */
export default function DurationText({ text }: { text: string }) {
  const parts = text.split(' ');
  return (
    <>
      {parts.map((part, index) => (
        <span key={`${part}-${index}`} className="nowrap">
          {part}
          {index < parts.length - 1 ? ' ' : ''}
        </span>
      ))}
    </>
  );
}
