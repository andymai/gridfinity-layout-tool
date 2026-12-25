import { forwardRef } from 'react';
import { Icon, type IconProps } from '../Icon';

export type EyeOffIconProps = Omit<IconProps, 'children'>;

/** Takes something out of the view without deleting it. */
export const EyeOffIcon = forwardRef<SVGSVGElement, EyeOffIconProps>((props, ref) => (
  <Icon ref={ref} {...props}>
    <path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19" />
    <path d="M6.6 6.6A18.5 18.5 0 0 0 2 12s3 8 10 8a9.7 9.7 0 0 0 5.4-1.6" />
    <path d="M9.9 9.9a3 3 0 1 0 4.2 4.2" />
    <line x1="2" y1="2" x2="22" y2="22" />
  </Icon>
));

EyeOffIcon.displayName = 'EyeOffIcon';
