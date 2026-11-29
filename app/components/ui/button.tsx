import React, { useState } from 'react';
import {
  ActivityIndicator,
  PressableProps,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { Gloss } from '@/components/ui/Finish';
import PressableScale from '@/components/ui/PressableScale';

export type ButtonVariant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
export type ButtonSize = 'default' | 'sm' | 'lg' | 'icon';

export interface ButtonProps extends Omit<PressableProps, 'style'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  asChild?: boolean;
  isLoading?: boolean;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  title?: string;
  children?: React.ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'default',
  size = 'default',
  isLoading = false,
  icon,
  iconPosition = 'left',
  title,
  children,
  disabled = false,
  style,
  textStyle,
  ...props
}) => {
  const { colors } = useTheme();
  const [isPressed, setIsPressed] = useState(false);

  const getVariantStyles = (
    isPressed: boolean
  ): {
    backgroundColor: string;
    color: string;
    borderColor?: string;
    borderWidth?: number;
  } => {
    switch (variant) {
      case 'default':
        return {
          backgroundColor: disabled
            ? colors.primaryDisabled
            : isPressed
              ? colors.primaryActive
              : colors.primary,
          color: colors.primaryForeground,
        };
      case 'destructive':
        return {
          backgroundColor: disabled
            ? colors.destructiveDisabled
            : isPressed
              ? colors.destructiveActive
              : colors.destructive,
          color: colors.destructiveForeground,
        };
      case 'outline':
        return {
          backgroundColor: isPressed ? colors.hairline : 'transparent',
          color: disabled ? colors.mutedForeground : colors.primary,
          borderColor: isPressed ? colors.primary : colors.border,
          borderWidth: 1,
        };
      case 'secondary':
        return {
          backgroundColor: !disabled && isPressed ? colors.secondaryActive : 'transparent',
          color: colors.secondaryForeground,
          borderColor: colors.hairline,
          borderWidth: StyleSheet.hairlineWidth,
        };
      case 'ghost':
        return {
          backgroundColor: isPressed ? colors.hairline : 'transparent',
          color: disabled ? colors.mutedForeground : colors.primary,
        };
      case 'link':
        return {
          backgroundColor: 'transparent',
          color: disabled ? colors.mutedForeground : colors.primary,
        };
      default:
        return {
          backgroundColor: colors.primary,
          color: colors.primaryForeground,
        };
    }
  };

  const getSizeStyles = (): {
    paddingHorizontal: number;
    paddingVertical: number;
    fontSize: number;
    height?: number;
    width?: number;
  } => {
    switch (size) {
      case 'sm':
        return {
          paddingHorizontal: 14,
          paddingVertical: 0,
          fontSize: 13,
          height: 36,
        };
      case 'lg':
        return {
          paddingHorizontal: 28,
          paddingVertical: 0,
          fontSize: 16,
          height: 54,
        };
      case 'icon':
        return {
          paddingHorizontal: 0,
          paddingVertical: 0,
          fontSize: 14,
          height: 44,
          width: 44,
        };
      case 'default':
      default:
        return {
          paddingHorizontal: 20,
          paddingVertical: 0,
          fontSize: 15,
          height: 46,
        };
    }
  };

  const sizeStyles = getSizeStyles();

  const renderContent = (isPressed: boolean) => {
    const variantStyles = getVariantStyles(isPressed);
    const content = title || children;

    if (size === 'icon' && icon) {
      return (
        <View style={styles.iconOnly}>
          {isLoading ? <ActivityIndicator size='small' color={variantStyles.color} /> : icon}
        </View>
      );
    }

    return (
      <View style={[styles.contentContainer, { height: sizeStyles.height }]}>
        {isLoading ? (
          <ActivityIndicator size='small' color={variantStyles.color} style={styles.loader} />
        ) : (
          <>
            {icon && iconPosition === 'left' && <View style={styles.leftIcon}>{icon}</View>}

            {content && typeof content === 'string' ? (
              <Text
                style={[
                  styles.text,
                  {
                    color: variantStyles.color,
                    fontSize: sizeStyles.fontSize,
                    textDecorationLine: variant === 'link' ? 'underline' : 'none',
                  },
                  textStyle,
                ]}
                numberOfLines={1}
              >
                {content}
              </Text>
            ) : (
              content
            )}

            {icon && iconPosition === 'right' && <View style={styles.rightIcon}>{icon}</View>}
          </>
        )}
      </View>
    );
  };

  const commonProps = {
    disabled: disabled || isLoading,
    accessibilityRole: 'button' as const,
    accessibilityState: { disabled: disabled || isLoading },
    ...props,
  };

  const variantStyles = getVariantStyles(isPressed);
  const gloss = variant === 'default' ? 'primary' : variant === 'secondary' ? 'surface' : null;
  const buttonStyle = [
    styles.button,
    {
      backgroundColor: variantStyles.backgroundColor,
      borderColor: variantStyles.borderColor,
      borderWidth: variantStyles.borderWidth,
      paddingHorizontal: sizeStyles.paddingHorizontal,
      height: sizeStyles.height,
      width: sizeStyles.width,
      // Filled variants have their own disabled colours; dimming them too made them unreadable.
      opacity: disabled && !HAS_DISABLED_COLOR[variant] ? 0.5 : 1,
      borderRadius: 12,
    },
    style,
  ];

  return (
    <PressableScale
      {...commonProps}
      onPressIn={(e) => {
        setIsPressed(true);
        props.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setIsPressed(false);
        props.onPressOut?.(e);
      }}
      style={buttonStyle}
    >
      {/* The finished fill sits over the flat colour, which shows through while pressed. Hidden
          rather than unmounted, so a press doesn't rebuild a gradient view each time. */}
      {gloss && (
        <View
          pointerEvents='none'
          style={[StyleSheet.absoluteFill, (disabled || isPressed) && styles.hidden]}
        >
          <Gloss tone={gloss} />
        </View>
      )}
      {renderContent(isPressed)}
    </PressableScale>
  );
};

const HAS_DISABLED_COLOR: Record<ButtonVariant, boolean> = {
  default: true,
  destructive: true,
  // Its disabled colour is a fill it doesn't have when enabled, so it dims instead.
  secondary: false,
  outline: false,
  ghost: false,
  link: false,
};

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
  button: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    minWidth: 32,
  },
  contentContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontWeight: '600',
    textAlign: 'center',
  },
  leftIcon: {
    marginRight: 8,
  },
  rightIcon: {
    marginLeft: 8,
  },
  loader: {
    alignSelf: 'center',
  },
  iconOnly: {
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
    height: '100%',
  },
});

export default Button;
