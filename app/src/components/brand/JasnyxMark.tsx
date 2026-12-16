import Image from "next/image";

type Props = {
  size?: number;
  className?: string;
  priority?: boolean;
};

/** Customer-facing Jasnyx mark (replaces the old TL text badge). */
export default function JasnyxMark({ size = 40, className = "", priority = false }: Props) {
  return (
    <Image
      src="/brand/jasnyx-mark.png"
      alt="Jasnyx"
      width={size}
      height={size}
      className={className}
      priority={priority}
    />
  );
}
