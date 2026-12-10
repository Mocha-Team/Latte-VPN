import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Location } from "../lib/api";
import { countryName, groupByCountry } from "../lib/countries";
import { colors, fonts } from "../lib/theme";
import { useVpn } from "../lib/vpn";
import { Chevron, FlagChip } from "./Glyphs";
import { Collapse } from "./Motion";
import { Row } from "./Row";
import { SignInForm } from "./SignInForm";
import { TextButton } from "./ui";
import { UsageBar } from "./UsageBar";

type RowExtras = { title?: string; detail?: string; trailing?: ReactNode };

function ServerRow({ index, location, busy, title = location.name, detail, trailing }: { index: number; location: Location; busy: boolean } & RowExtras) {
  const vpn = useVpn();
  const { selection, state } = vpn;
  const selected = selection?.source === "account" && selection.id === location.id;
  return (
    <Row
      index={index}
      selected={selected}
      active={state.connected && state.source === "account" && state.locationId === location.id}
      disabled={!location.online || busy}
      onPress={() => vpn.select({ source: "account", id: location.id })}
      lead={<FlagChip countryCode={location.countryCode} />}
      title={title}
      detail={location.online ? detail : "Offline"}
      accessibilityLabel={`${title}, ${detail ? `${detail}, ` : ""}${location.online ? "online" : "offline"}${selected ? ", selected" : ""}`}
      trailing={trailing}
    />
  );
}

function CountryGroup({ index, servers, busy }: { index: number; servers: Location[]; busy: boolean }) {
  const { selection, state } = useVpn();
  const [open, setOpen] = useState(false);
  const selectedId = selection?.source === "account" ? selection.id : null;
  const activeId = state.connected && state.source === "account" ? state.locationId : null;
  const preferred = servers.find((server) => server.id === selectedId) ?? servers.find((server) => server.id === activeId);
  const shown = preferred ?? servers.find((server) => server.online) ?? servers[0];
  const country = countryName(shown.countryCode);
  const count = `${servers.length} ${servers.length === 1 ? "server" : "servers"}`;

  return (
    <View>
      <ServerRow
        index={index}
        location={shown}
        busy={busy}
        title={country}
        detail={preferred?.name ?? count}
        trailing={
          <Pressable
            onPress={() => setOpen(!open)}
            accessibilityRole="button"
            accessibilityLabel={`${open ? "Hide" : "Show"} ${country} servers`}
            accessibilityState={{ expanded: open }}
            style={styles.toggle}
          >
            <Chevron open={open} />
          </Pressable>
        }
      />
      <Collapse open={open}>
        <View style={styles.children}>
          {servers.map((server) => (
            <ServerRow key={server.id} index={0} location={server} busy={busy} />
          ))}
        </View>
      </Collapse>
    </View>
  );
}

export function LatteTab({ busy }: { busy: boolean }) {
  const vpn = useVpn();
  const { locations, locationsStatus, usage, state } = vpn;

  if (!vpn.signedIn) return <SignInForm />;

  return (
    <View style={styles.root}>
      {locations.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>
            {locationsStatus === "loading" ? "Loading locations" : locationsStatus === "failed" ? "Could not load locations" : "No locations available"}
          </Text>
          {locationsStatus !== "loading" ? <TextButton label="Retry" onPress={() => void vpn.loadLocations()} /> : null}
        </View>
      ) : (
        <View style={styles.list}>
          {groupByCountry(locations).map((servers, index) => (
            <CountryGroup key={servers[0].countryCode} index={index} servers={servers} busy={busy} />
          ))}
        </View>
      )}

      {usage ? <UsageBar usage={usage} live={state.connected && state.source === "account"} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  list: { gap: 6 },
  children: { gap: 6, paddingTop: 6, paddingLeft: 20 },
  toggle: { width: 44, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", gap: 10, paddingVertical: 24 },
  emptyText: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
});
