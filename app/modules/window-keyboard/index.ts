import { requireOptionalNativeModule } from 'expo';

export const WindowKeyboard = requireOptionalNativeModule<{
  isVisible(): Promise<boolean | null>;
}>('WindowKeyboard');
