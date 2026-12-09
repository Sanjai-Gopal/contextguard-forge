import type { FC } from 'react';
import type {
  BadgeProps,
  BoxProps,
  ButtonProps,
  CheckboxProps,
  HeadingProps,
  InlineProps,
  LozengeProps,
  SectionMessageProps,
  SpinnerProps,
  StackProps,
  TextAreaProps,
  TextProps,
  TextfieldProps
} from '@atlaskit/forge-react-types';

declare module '@forge/react' {
  export const Badge: FC<BadgeProps>;
  export const Box: FC<BoxProps>;
  export const Button: FC<ButtonProps>;
  export const Checkbox: FC<
    Omit<CheckboxProps, 'onBlur' | 'onFocus'> & Partial<Pick<CheckboxProps, 'onBlur' | 'onFocus'>>
  >;
  export const Heading: FC<HeadingProps>;
  export const Inline: FC<InlineProps>;
  export const Lozenge: FC<LozengeProps>;
  export const SectionMessage: FC<SectionMessageProps>;
  export const Spinner: FC<SpinnerProps>;
  export const Stack: FC<StackProps>;
  export const Text: FC<TextProps>;
  export const TextArea: FC<TextAreaProps>;
  export const Textfield: FC<TextfieldProps>;
}
