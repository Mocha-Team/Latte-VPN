import { useEffect, useState } from "react";
import { findUpdate, installUpdate, type AppUpdate } from "../lib/appUpdate";
import { useToast } from "../lib/toast";
import { Button } from "./ui";

export function UpdateNotice() {
  const [update, setUpdate] = useState<AppUpdate | null>(null);
  const [installing, setInstalling] = useState(false);
  const { show } = useToast();

  useEffect(() => {
    findUpdate().then(setUpdate, () => undefined);
  }, []);

  if (!update) return null;

  async function install(target: AppUpdate) {
    setInstalling(true);
    try {
      await installUpdate(target);
    } catch {
      show("Could not install the update. Try again.", "error");
    }
    setInstalling(false);
  }

  return <Button label={`Update to ${update.version}`} variant="ghost" loading={installing} onPress={() => void install(update)} />;
}
