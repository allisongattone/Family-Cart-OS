import { Feather } from "@expo/vector-icons";
import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from "react-native";

import { useColors } from "@/hooks/useColors";

export const Card: React.FC<{
  children: React.ReactNode;
  style?: ViewStyle;
  elevated?: boolean;
}> = ({ children, style, elevated = false }) => {
  const c = useColors();
  return (
    <View
      style={[
        {
          backgroundColor: c.card,
          borderRadius: 18,
          padding: 16,
          borderWidth: elevated ? 0 : 1,
          borderColor: c.border,
          ...(elevated
            ? {
                shadowColor: "#1c2620",
                shadowOpacity: 0.05,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 4 },
                elevation: 1,
              }
            : {}),
        },
        style,
      ]}
    >
      {children}
    </View>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
  style?: ViewStyle;
}> = ({ title, subtitle, trailing, style }) => {
  const c = useColors();
  return (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: "flex-end",
          justifyContent: "space-between",
          marginBottom: 10,
          marginTop: 4,
        },
        style,
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text
          style={{
            fontFamily: "Inter_700Bold",
            fontSize: 19,
            color: c.foreground,
            letterSpacing: -0.3,
          }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              fontFamily: "Inter_400Regular",
              fontSize: 13,
              color: c.mutedForeground,
              marginTop: 2,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
};

export const Badge: React.FC<{
  label: string;
  tone?: "default" | "success" | "warn" | "danger" | "info" | "muted";
  icon?: keyof typeof Feather.glyphMap;
  style?: ViewStyle;
}> = ({ label, tone = "default", icon, style }) => {
  const c = useColors();
  const palette: Record<string, { bg: string; fg: string }> = {
    default: { bg: c.chip, fg: c.chipForeground },
    success: { bg: "#dfeee5", fg: c.success },
    warn: { bg: "#f5e3c8", fg: c.warning },
    danger: { bg: "#f3d5d1", fg: c.destructive },
    info: { bg: "#dde6f0", fg: "#3a4a6c" },
    muted: { bg: c.muted, fg: c.mutedForeground },
  };
  const p = palette[tone]!;
  return (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          backgroundColor: p.bg,
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 999,
          alignSelf: "flex-start",
        },
        style,
      ]}
    >
      {icon ? <Feather name={icon} size={11} color={p.fg} /> : null}
      <Text
        style={{
          fontFamily: "Inter_600SemiBold",
          fontSize: 11,
          color: p.fg,
          letterSpacing: 0.2,
        }}
      >
        {label}
      </Text>
    </View>
  );
};

export const PillButton: React.FC<{
  label: string;
  onPress: () => void;
  icon?: keyof typeof Feather.glyphMap;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  small?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}> = ({ label, onPress, icon, variant = "primary", small, disabled, style }) => {
  const c = useColors();
  const palette = {
    primary: { bg: c.primary, fg: c.primaryForeground, border: c.primary },
    secondary: { bg: c.secondary, fg: c.secondaryForeground, border: c.secondary },
    ghost: { bg: "transparent", fg: c.foreground, border: c.border },
    danger: { bg: c.destructive, fg: c.destructiveForeground, border: c.destructive },
  }[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        {
          backgroundColor: palette.bg,
          borderRadius: 999,
          paddingHorizontal: small ? 12 : 16,
          paddingVertical: small ? 7 : 11,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          borderWidth: 1,
          borderColor: palette.border,
          opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {icon ? (
        <Feather name={icon} size={small ? 13 : 15} color={palette.fg} />
      ) : null}
      <Text
        style={{
          color: palette.fg,
          fontFamily: "Inter_600SemiBold",
          fontSize: small ? 12 : 14,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
};

export const Avatar: React.FC<{
  initials: string;
  color: string;
  size?: number;
  style?: ViewStyle;
}> = ({ initials, color, size = 36, style }) => (
  <View
    style={[
      {
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        alignItems: "center",
        justifyContent: "center",
      },
      style,
    ]}
  >
    <Text
      style={{
        color: "#fff",
        fontFamily: "Inter_700Bold",
        fontSize: size * 0.36,
      }}
    >
      {initials}
    </Text>
  </View>
);

export const ProgressBar: React.FC<{
  value: number; // 0..1
  height?: number;
  color?: string;
  bg?: string;
  style?: ViewStyle;
}> = ({ value, height = 8, color, bg, style }) => {
  const c = useColors();
  const v = Math.max(0, Math.min(1, value));
  return (
    <View
      style={[
        {
          height,
          backgroundColor: bg ?? c.muted,
          borderRadius: height / 2,
          overflow: "hidden",
        },
        style,
      ]}
    >
      <View
        style={{
          width: `${v * 100}%`,
          height: "100%",
          backgroundColor: color ?? c.primary,
          borderRadius: height / 2,
        }}
      />
    </View>
  );
};

export const EmptyState: React.FC<{
  icon: keyof typeof Feather.glyphMap;
  title: string;
  body?: string;
  action?: React.ReactNode;
}> = ({ icon, title, body, action }) => {
  const c = useColors();
  return (
    <View
      style={{
        alignItems: "center",
        paddingVertical: 36,
        paddingHorizontal: 24,
      }}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: c.muted,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 12,
        }}
      >
        <Feather name={icon} size={24} color={c.mutedForeground} />
      </View>
      <Text
        style={{
          fontFamily: "Inter_600SemiBold",
          fontSize: 16,
          color: c.foreground,
          marginBottom: 4,
        }}
      >
        {title}
      </Text>
      {body ? (
        <Text
          style={{
            fontFamily: "Inter_400Regular",
            fontSize: 13,
            color: c.mutedForeground,
            textAlign: "center",
          }}
        >
          {body}
        </Text>
      ) : null}
      {action ? <View style={{ marginTop: 16 }}>{action}</View> : null}
    </View>
  );
};

export const Divider: React.FC<{ style?: ViewStyle }> = ({ style }) => {
  const c = useColors();
  return (
    <View
      style={[{ height: 1, backgroundColor: c.border, marginVertical: 8 }, style]}
    />
  );
};

export const ScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
}> = ({ title, subtitle, trailing }) => {
  const c = useColors();
  return (
    <View
      style={{
        paddingHorizontal: 20,
        paddingTop: 4,
        paddingBottom: 12,
        flexDirection: "row",
        alignItems: "flex-end",
        justifyContent: "space-between",
      }}
    >
      <View style={{ flex: 1 }}>
        <Text
          style={{
            fontFamily: "Inter_700Bold",
            fontSize: 28,
            color: c.foreground,
            letterSpacing: -0.6,
          }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              fontFamily: "Inter_400Regular",
              fontSize: 14,
              color: c.mutedForeground,
              marginTop: 2,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
};

export const InlineStat: React.FC<{
  label: string;
  value: string;
  tone?: "default" | "success" | "warn" | "danger";
  style?: ViewStyle;
}> = ({ label, value, tone = "default", style }) => {
  const c = useColors();
  const colorMap: Record<string, string> = {
    default: c.foreground,
    success: c.success,
    warn: c.warning,
    danger: c.destructive,
  };
  return (
    <View style={style}>
      <Text
        style={{
          fontFamily: "Inter_500Medium",
          fontSize: 11,
          color: c.mutedForeground,
          textTransform: "uppercase",
          letterSpacing: 0.6,
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          fontFamily: "Inter_700Bold",
          fontSize: 22,
          color: colorMap[tone],
          marginTop: 2,
          letterSpacing: -0.4,
        }}
      >
        {value}
      </Text>
    </View>
  );
};

export const RowItem: React.FC<{
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
  onPress?: () => void;
  style?: ViewStyle;
  titleStyle?: TextStyle;
}> = ({ leading, title, subtitle, trailing, onPress, style, titleStyle }) => {
  const c = useColors();
  const content = (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingVertical: 10,
        },
        style,
      ]}
    >
      {leading ? <View>{leading}</View> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={[
            {
              fontFamily: "Inter_600SemiBold",
              fontSize: 14.5,
              color: c.foreground,
            },
            titleStyle,
          ]}
          numberOfLines={1}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              fontFamily: "Inter_400Regular",
              fontSize: 12.5,
              color: c.mutedForeground,
              marginTop: 2,
            }}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <View>{trailing}</View> : null}
    </View>
  );
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      >
        {content}
      </Pressable>
    );
  }
  return content;
};

export const Stepper: React.FC<{
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  format?: (v: number) => string;
}> = ({ value, onChange, step = 1, min = 0, format }) => {
  const c = useColors();
  const styles = StyleSheet.create({
    btn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: c.muted,
      alignItems: "center",
      justifyContent: "center",
    },
    val: {
      fontFamily: "Inter_600SemiBold",
      fontSize: 14,
      color: c.foreground,
      minWidth: 38,
      textAlign: "center",
    },
  });
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Pressable
        style={styles.btn}
        onPress={() => onChange(Math.max(min, value - step))}
      >
        <Feather name="minus" size={14} color={c.foreground} />
      </Pressable>
      <Text style={styles.val}>{format ? format(value) : value.toString()}</Text>
      <Pressable style={styles.btn} onPress={() => onChange(value + step)}>
        <Feather name="plus" size={14} color={c.foreground} />
      </Pressable>
    </View>
  );
};
