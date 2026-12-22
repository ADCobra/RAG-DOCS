import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function TextField({
  label,
  ...props
}: { label: string; name: string } & React.ComponentProps<"input">) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={props.name}>{label}</Label>
      <Input id={props.name} required {...props} />
    </div>
  );
}

export default TextField;
