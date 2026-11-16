import { useState } from "react";
import { RefreshCw, CircleCheck, CircleAlert } from "lucide-react";
import { api, errorMessage } from "../api/client";
import { useStats } from "../context/StatsContext";
import { useToast } from "../components/Toast";
import { Button, Callout, PageHeader } from "../components/ui";
import RemoteBrowserView from "../components/RemoteBrowserView";

export default function LinkedInConnect() {
  const toast = useToast();
  const { stats, refresh } = useStats();
  const [live, setLive] = useState(null);
  const [checking, setChecking] = useState(false);

  async function check() {
    setChecking(true);
    try {
      const { data } = await api.get("/browser/status");
      setLive(data.loggedIn);
      refresh();
      if (data.busy) toast.info("A run is using the browser", "Showing the last known status.");
    } catch (err) {
      toast.error("Couldn't check", errorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  const loggedIn = live ?? stats?.setup?.linkedin ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="LinkedIn"
        description="A private browser on the server, logged into your LinkedIn. You can watch it work here during a run."
        actions={
          <Button icon={RefreshCw} onClick={check} loading={checking}>
            Check status
          </Button>
        }
      />

      {loggedIn === true && (
        <Callout tone="success" icon={CircleCheck} title="Connected">
          Your session is stored in your own browser profile and survives restarts.
        </Callout>
      )}
      {loggedIn === false && (
        <Callout tone="warn" icon={CircleAlert} title="Not logged in">
          Click into the browser below and log in with your email and password.
        </Callout>
      )}

      <RemoteBrowserView
        onStatus={(v) => {
          if (v !== live) {
            setLive(v);
            if (v) refresh();
          }
        }}
      />
    </div>
  );
}
