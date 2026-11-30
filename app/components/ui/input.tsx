import React, { forwardRef, useState } from 'react';
import {
  StyleProp,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
  StyleSheet,
} from 'react-native';
import { useTheme } from '@/context/ThemeContext';

export type InputVariant = 'default' | 'outline' | 'filled' | 'ghost';
export type InputSize = 'sm' | 'md' | 'lg';

export interface InputProps extends Omit<TextInputProps, 'style'> {
  variant?: InputVariant;
  size?: InputSize;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  error?: boolean;
  errorText?: string;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  labelText?: string;
}

const Input = forwardRef<TextInput, InputProps>(
  (
    {
      variant = 'default',
      size = 'md',
      leftIcon,
      rightIcon,
      error = false,
      errorText,
      containerStyle,
      inputStyle,
      labelText,
      placeholderTextColor,
      onFocus,
      onBlur,
      ...props
    },
    ref
  ) => {
    const { colors, theme } = useTheme();
    const [isFocused, setIsFocused] = useState(false);

    const getSizeStyles = (): {
      height: number;
      paddingHorizontal: number;
      fontSize: number;
    } => {
      switch (size) {
        case 'sm':
          return {
            height: 38,
            paddingHorizontal: 12,
            fontSize: 13,
          };
        case 'lg':
          return {
            height: 56,
            paddingHorizontal: 20,
            fontSize: 16,
          };
        case 'md':
        default:
          return {
            height: 48,
            paddingHorizontal: 16,
            fontSize: 15,
          };
      }
    };

    const getVariantStyles = (): TextStyle => {
      const borderWidth = variant === 'default' ? 0 : 1;

      switch (variant) {
        case 'outline':
          return {
            backgroundColor: 'transparent',
            borderColor: error ? colors.destructive : isFocused ? colors.primary : colors.border,
            borderWidth,
          };
        case 'filled':
          return {
            backgroundColor:
              theme === 'light'
                ? isFocused
                  ? colors.secondary
                  : colors.muted
                : isFocused
                  ? colors.muted || colors.secondary
                  : colors.secondary,
            borderWidth: 1,
            borderColor: isFocused ? colors.primary : 'transparent',
          };
        case 'ghost':
          return {
            backgroundColor: 'transparent',
            borderWidth: 0,
            borderBottomWidth: isFocused ? 1.5 : 0,
            borderBottomColor: isFocused ? colors.primary : undefined,
          };
        case 'default':
        default:
          return {
            backgroundColor: 'transparent',
            borderWidth: 0,
            borderBottomWidth: 1.5,
            borderBottomColor: error
              ? colors.destructive
              : isFocused
                ? colors.primary
                : colors.input,
          };
      }
    };

    const sizeStyles = getSizeStyles();
    const variantStyles = getVariantStyles();
    const defaultPlaceholderColor = colors.mutedForeground;

    return (
      <View style={[styles.container, containerStyle]}>
        {labelText && (
          <Text style={[styles.label, { color: isFocused ? colors.primary : colors.foreground }]}>
            {labelText}
          </Text>
        )}
        <View style={styles.field}>
          {leftIcon && (
            <View
              style={{
                position: 'absolute',
                left: 0,
                width: sizeStyles.height,
                height: sizeStyles.height,
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10,
              }}
            >
              {leftIcon}
            </View>
          )}

          <TextInput
            ref={ref}
            style={[
              {
                color: props.editable === false ? colors.mutedForeground : colors.foreground,
                flex: 1,
                minWidth: 0,
                // A multiline field grows with its text instead of scrolling inside one line.
                ...(props.multiline
                  ? { minHeight: sizeStyles.height }
                  : { height: sizeStyles.height }),
                paddingLeft: leftIcon ? sizeStyles.height : sizeStyles.paddingHorizontal,
                paddingRight: rightIcon ? sizeStyles.height : sizeStyles.paddingHorizontal,
                fontSize: sizeStyles.fontSize,
                borderRadius: size === 'sm' ? 8 : size === 'lg' ? 16 : 12,
                ...variantStyles,
              },
              props.editable === false && styles.readOnly,
              inputStyle,
            ]}
            placeholderTextColor={placeholderTextColor || defaultPlaceholderColor}
            {...props}
            // After the spread: a caller's own handlers used to replace these, and the field
            // never showed that it had focus.
            onFocus={(e) => {
              setIsFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setIsFocused(false);
              onBlur?.(e);
            }}
          />

          {rightIcon && (
            <View
              style={{
                position: 'absolute',
                right: 0,
                width: sizeStyles.height,
                height: sizeStyles.height,
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10,
              }}
            >
              {rightIcon}
            </View>
          )}
        </View>

        {error && errorText && (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{errorText}</Text>
        )}
      </View>
    );
  }
);

Input.displayName = 'Input';

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
    minWidth: 0,
  },
  field: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  label: { marginBottom: 8, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  readOnly: { opacity: 0.7 },
  errorText: { marginTop: 6, fontSize: 12, lineHeight: 16, fontWeight: '500' },
});

export { Input };
export default Input;
