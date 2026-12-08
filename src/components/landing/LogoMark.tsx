import Image from "next/image";
import { cn } from "@/lib/utils";

interface LogoMarkProps {
  src: string;
  alt: string;
  size?: number;
  invertOnDark?: boolean;
  className?: string;
}

export function LogoMark({
  src,
  alt,
  size = 18,
  invertOnDark = false,
  className,
}: LogoMarkProps) {
  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      className={cn(
        "shrink-0 object-contain",
        invertOnDark && "brightness-0 invert",
        className
      )}
    />
  );
}
