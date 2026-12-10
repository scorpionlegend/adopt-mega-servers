interface IconProps {
  name: string;
  className?: string;
}

export function Icon({ name, className }: IconProps) {
  return (
    <svg className={className ? "ico " + className : "ico"} aria-hidden="true">
      <use href={"#" + name} />
    </svg>
  );
}
