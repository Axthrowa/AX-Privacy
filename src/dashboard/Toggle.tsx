import * as RadixSwitch from '@radix-ui/react-switch';
import { useId } from 'react';

interface SwitchProps {
  checked: boolean;
  disabled?: boolean;
  small?: boolean;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  onChange(checked: boolean): void;
}

/** Radix switch: a button with role="switch" and aria-checked, styled by .switch in styles.css. */
export function Switch({ checked, disabled, small, onChange, ...aria }: SwitchProps) {
  return (
    <RadixSwitch.Root
      className={`switch${small ? ' switch-sm' : ''}`}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      {...aria}
    >
      <RadixSwitch.Thumb className="slider" />
    </RadixSwitch.Root>
  );
}

interface Props {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange(checked: boolean): void;
}

export function Toggle({ label, checked, disabled, onChange }: Props) {
  const id = useId();
  return (
    <label className={`toggle${disabled ? ' disabled' : ''}`}>
      <span id={id}>{label}</span>
      <Switch checked={checked} disabled={disabled} onChange={onChange} aria-labelledby={id} />
    </label>
  );
}
