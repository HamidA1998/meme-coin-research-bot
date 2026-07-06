import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  CircleDollarSign,
  Eye,
  FileClock,
  Gauge,
  ListChecks,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  Wallet,
  XCircle,
  Zap
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { createDashboardData, type CopyQueueItem, type DashboardData, type Position, type WalletRow } from "./data.js";
import "./styles.css";

type Screen = "command" | "account" | "wallets" | "copy" | "radar" | "positions" | "execution" | "risk" | "audit";
type ApiStatus = "connecting" | "online" | "offline";

const screens: Array<{ id: Screen; label: string; icon: React.ElementType }> = [
  { id: "command", label: "Command", icon: Gauge },
  { id: "account", label: "Account", icon: CircleDollarSign },
  { id: "wallets", label: "Wallets", icon: Wallet },
  { id: "copy", label: "Copy Queue", icon: Activity },
  { id: "radar", label: "Launch Radar", icon: Radar },
  { id: "positions", label: "Positions", icon: Target },
  { id: "execution", label: "Execution", icon: ListChecks },
  { id: "risk", label: "Risk", icon: Shield },
  { id: "audit", label: "Audit", icon: FileClock }
];

function App() {
  const [screen, setScreen] = useState<Screen>("command");
  const [data, setData] = useState<DashboardData>(() => createDashboardData());
  const [apiStatus, setApiStatus] = useState<ApiStatus>("connecting");
  const [selectedWalletAddress, setSelectedWalletAddress] = useState(data.wallets[0]?.address ?? "");
  const [selectedQueueId, setSelectedQueueId] = useState(data.queue[0]?.id ?? "");
  const [scanResult, setScanResult] = useState<string>("No live scan requested yet.");
  const [previewResult, setPreviewResult] = useState<string>("Select a copy signal and build a preview transaction.");
  const [sendResult, setSendResult] = useState<string>("Arm live copy, preview, then send only if the micro trade still makes sense.");
  const [exitResult, setExitResult] = useState<string>("Open positions will show exit previews here.");
  const selectedWallet = data.wallets.find((wallet) => wallet.address === selectedWalletAddress) ?? data.wallets[0];
  const selectedQueue = data.queue.find((item) => item.id === selectedQueueId) ?? data.queue[0];

  const loadDashboard = useCallback(async () => {
    try {
      const response = await fetch("/api/dashboard");
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error?.message ?? "Dashboard API failed");
      setData(payload.data);
      setApiStatus("online");
    } catch {
      setData((current) => createDashboardData({ copyEnabled: current.status.copyEnabled, apiOnline: false }));
      setApiStatus("offline");
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
    const timer = window.setInterval(() => void loadDashboard(), 60_000);
    return () => window.clearInterval(timer);
  }, [loadDashboard]);

  useEffect(() => {
    if (!data.wallets.some((wallet) => wallet.address === selectedWalletAddress)) {
      setSelectedWalletAddress(data.wallets[0]?.address ?? "");
    }
    if (!data.queue.some((item) => item.id === selectedQueueId)) {
      setSelectedQueueId(data.queue[0]?.id ?? "");
    }
  }, [data, selectedQueueId, selectedWalletAddress]);

  const setCopyEnabled = async (enabled: boolean) => {
    try {
      const response = await fetch("/api/actions/copy-enabled", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled })
      });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error?.message ?? "Action failed");
      setData(payload.data);
      setApiStatus("online");
    } catch {
      setData((current) => createDashboardData({ copyEnabled: enabled, apiOnline: false }));
      setApiStatus("offline");
    }
  };

  const setKillSwitch = async (enabled: boolean) => {
    try {
      const response = await fetch("/api/actions/kill-switch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled })
      });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error?.message ?? "Action failed");
      setData(payload.data);
      setApiStatus("online");
    } catch {
      setData((current) => createDashboardData({ copyEnabled: false, killSwitch: enabled, apiOnline: false }));
      setApiStatus("offline");
    }
  };

  const runLiveScan = async () => {
    setScanResult("Running DEX scan...");
    try {
      const response = await fetch("/api/scan?chains=solana,base,ethereum,bsc&limit=6&minLiquidityUsd=25000");
      const payload = await response.json();
      if (!payload.success) {
        setScanResult(payload.error?.message ?? "Scan failed.");
        setApiStatus("online");
        return;
      }
      const summary = payload.data.results
        .slice(0, 3)
        .map((item: { token: { symbol: string }; score: number; stance: string }) => `${item.token.symbol}: ${item.score} (${item.stance})`)
        .join(" · ");
      setScanResult(summary || "Scan returned no candidates above filters.");
      setApiStatus("online");
    } catch (error) {
      setScanResult(error instanceof Error ? error.message : "Scan failed.");
      setApiStatus("offline");
    }
  };

  const previewSelectedTrade = async () => {
    if (!selectedQueue) return;
    setPreviewResult("Building unsigned transaction preview...");
    try {
      const response = await fetch("/api/live/preview-buy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenAddress: selectedQueue.tokenAddress,
          sol: selectedQueue.solAmount || 0.001,
          pool: "auto",
          slippagePercent: selectedQueue.entryGate?.recommendedSlippagePercent || 5,
          priorityFeeSol: selectedQueue.entryGate?.recommendedPriorityFeeSol,
          maxSolPerTrade: data.risk.maxSolPerTrade
        })
      });
      const payload = await response.json();
      if (!payload.success) {
        setPreviewResult(payload.error?.message ?? "Preview failed.");
        setApiStatus("online");
        return;
      }
      setPreviewResult(`Preview built: ${payload.data.transactionBase64?.slice(0, 18) ?? "transaction"}...`);
      setApiStatus("online");
    } catch (error) {
      setPreviewResult(error instanceof Error ? error.message : "Preview failed.");
      setApiStatus("offline");
    }
  };

  const sendSelectedTrade = async () => {
    if (!selectedQueue) return;
    if (!data.status.copyEnabled || data.status.killSwitch || !data.risk.canOpenNewTrade || selectedQueue.action !== "copy" || selectedQueue.entryGate?.status === "review" || selectedQueue.entryGate?.status === "block") {
      setSendResult("Send blocked by copy/risk gates.");
      return;
    }
    const confirmed = window.confirm(`Send a live ${selectedQueue.solAmount.toFixed(3)} SOL micro buy for ${selectedQueue.token}?`);
    if (!confirmed) {
      setSendResult("Send cancelled.");
      return;
    }
    setSendResult("Sending micro buy...");
    try {
      const response = await fetch("/api/live/send-buy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenAddress: selectedQueue.tokenAddress,
          sol: selectedQueue.solAmount,
          pool: "auto",
          slippagePercent: selectedQueue.entryGate?.recommendedSlippagePercent || 5,
          priorityFeeSol: selectedQueue.entryGate?.recommendedPriorityFeeSol,
          confirmation: "SEND_MICRO_TRADE"
        })
      });
      const payload = await response.json();
      if (!payload.success) {
        setSendResult(payload.error?.message ?? "Send failed.");
        setApiStatus("online");
        return;
      }
      setSendResult(`Sent: ${payload.data.signature ?? "transaction submitted"}`);
      await loadDashboard();
      setApiStatus("online");
    } catch (error) {
      setSendResult(error instanceof Error ? error.message : "Send failed.");
      setApiStatus("offline");
    }
  };

  const previewExit = async (position: Position) => {
    const percent = position.exitPlan?.recommendedSellPercent || 100;
    setExitResult(`Building exit preview for ${position.token} (${percent}%)...`);
    try {
      const response = await fetch("/api/live/preview-sell", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenAddress: position.tokenAddress, percent, pool: "auto" })
      });
      const payload = await response.json();
      if (!payload.success) {
        setExitResult(payload.error?.message ?? "Exit preview failed.");
        setApiStatus("online");
        return;
      }
      setExitResult(`Exit preview built: ${payload.data.transactionBase64?.slice(0, 18) ?? "transaction"}...`);
      setApiStatus("online");
    } catch (error) {
      setExitResult(error instanceof Error ? error.message : "Exit preview failed.");
      setApiStatus("offline");
    }
  };

  const sendExit = async (position: Position) => {
    const percent = position.exitPlan?.recommendedSellPercent || 100;
    const confirmed = window.confirm(`Sell ${percent}% of ${position.token}?`);
    if (!confirmed) {
      setExitResult("Exit cancelled.");
      return;
    }
    setExitResult(`Sending exit for ${position.token}...`);
    try {
      const response = await fetch("/api/live/send-sell", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenAddress: position.tokenAddress, percent, pool: "auto", confirmation: "SELL_POSITION" })
      });
      const payload = await response.json();
      if (!payload.success) {
        setExitResult(payload.error?.message ?? "Exit failed.");
        setApiStatus("online");
        return;
      }
      setExitResult(`Exit sent: ${payload.data.signature ?? "transaction submitted"}`);
      await loadDashboard();
      setApiStatus("online");
    } catch (error) {
      setExitResult(error instanceof Error ? error.message : "Exit failed.");
      setApiStatus("offline");
    }
  };

  const content = {
    command: <CommandScreen data={data} selectedQueue={selectedQueue} onPreview={previewSelectedTrade} previewResult={previewResult} />,
    account: <AccountScreen data={data} />,
    wallets: <WalletsScreen data={data} selectedWallet={selectedWallet} onSelectWallet={setSelectedWalletAddress} />,
    copy: <CopyScreen data={data} selectedQueue={selectedQueue} onSelectQueue={setSelectedQueueId} onPreview={previewSelectedTrade} onSend={sendSelectedTrade} previewResult={previewResult} sendResult={sendResult} />,
    radar: <RadarScreen data={data} onScan={runLiveScan} scanResult={scanResult} />,
    positions: <PositionsScreen data={data} onPreviewExit={previewExit} onSendExit={sendExit} exitResult={exitResult} />,
    execution: <ExecutionScreen data={data} />,
    risk: <RiskScreen data={data} onKillSwitch={setKillSwitch} onCopyEnabled={setCopyEnabled} />,
    audit: <AuditScreen data={data} />
  } satisfies Record<Screen, React.ReactNode>;

  return (
    <main className="app-shell">
      <aside className="sidebar" aria-label="Meme Scout navigation">
        <div className="brand">
          <div className="brand-mark">MS</div>
          <div>
            <strong>Meme Scout</strong>
            <span>Control</span>
          </div>
        </div>
        <nav>
          {screens.map((item) => {
            const Icon = item.icon;
            return (
              <button className={screen === item.id ? "nav-item active" : "nav-item"} key={item.id} onClick={() => setScreen(item.id)}>
                <Icon size={17} /> {item.label}
              </button>
            );
          })}
        </nav>
        <div className="side-status">
          <span className={data.status.copyEnabled ? "pulse on" : "pulse"} />
          {data.status.copyEnabled ? "Live copy armed" : "Copy trading paused"}
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <div className="status-line">
              <ApiPill status={apiStatus} />
              <span>{data.status.walletConfigured ? "Wallet configured" : "Wallet preview only"}</span>
              <span>{data.status.heliusConfigured ? "Helius connected" : "Helius key missing"}</span>
            </div>
            <h1>Trading command center</h1>
            <p>Wallet intelligence, launch radar, copy-trade planning, live execution previews, risk controls, and audit trails in one cockpit.</p>
          </div>
          <div className="topbar-actions">
            <button className="ghost-button" onClick={() => void loadDashboard()}>
              <RefreshCw size={16} /> Refresh
            </button>
            <button className={data.status.copyEnabled ? "danger-button" : "primary-button"} onClick={() => void setCopyEnabled(!data.status.copyEnabled)}>
              {data.status.copyEnabled ? <Pause size={16} /> : <Play size={16} />}
              {data.status.copyEnabled ? "Pause live copy" : "Arm live copy"}
            </button>
          </div>
        </header>

        <section className="metric-grid">
          <Metric label="Account balance" value={formatSol(data.metrics.accountSolBalance)} detail={data.account.walletAddress ? shortAddress(data.account.walletAddress) : "wallet not configured"} tone={data.account.solBalance === null ? "warn" : "good"} />
          <Metric label="Account trades" value={data.metrics.recentAccountTrades.toString()} detail={`${data.metrics.tokenHoldingCount} token balances loaded`} tone="info" />
          <Metric label="API pipes live" value={`${data.metrics.liveProviderCount}/${data.account.providerStatus.length}`} detail="RPC, Helius, launch, execution" tone={data.metrics.liveProviderCount >= 4 ? "good" : "warn"} />
          <Metric label="Risk deployed" value={`${data.metrics.riskDeployedSol.toFixed(3)} SOL`} detail={`${data.metrics.sessionRiskCapSol.toFixed(3)} SOL session cap`} tone="warn" />
        </section>

        {content[screen]}
      </section>
    </main>
  );
}

function CommandScreen({ data, selectedQueue, onPreview, previewResult }: { data: DashboardData; selectedQueue?: CopyQueueItem; onPreview: () => void; previewResult: string }) {
  return (
    <>
      <section className="desk-grid screen-section">
        <div className="desk-panel desk-primary">
          <div className="desk-kicker">
            <span className="pulse on" />
            Bot judgement
          </div>
          <h2>{selectedQueue?.action === "copy" ? "One signal is clean enough to preview" : "Hold fire until the gates clear"}</h2>
          <p>
            The system is ranking source wallets, launch freshness, liquidity, open risk, and missing infrastructure before it lets a trade reach execution.
          </p>
          <div className="desk-actions">
            <button className="primary-button compact" onClick={onPreview} disabled={!selectedQueue}>
              <Zap size={15} /> Build preview
            </button>
            <span>{selectedQueue ? `${selectedQueue.token} · ${selectedQueue.solAmount.toFixed(3)} SOL planned` : "No signal selected"}</span>
          </div>
        </div>
        <OpportunityFunnel data={data} />
      </section>

      <CommandSignalStrip data={data} />

      <section className="main-grid screen-section">
        <Panel title="Equity and Drawdown" action="Session">
          <EquityChart data={data} />
        </Panel>
        <Panel title="Risk Governor" action={data.status.copyEnabled ? "Armed" : "Paused"}>
          <RiskStack data={data} />
        </Panel>
      </section>
      <section className="command-grid">
        <Panel title="Next Best Action" action={selectedQueue?.token ?? "No signal"}>
          <div className="action-plan">
            <Sparkles size={20} />
            <div>
              <strong>{selectedQueue?.action === "copy" ? "Build unsigned transaction preview" : "Hold until risk clears"}</strong>
              <span>{selectedQueue?.reasons.join(" · ")}</span>
            </div>
            <button className="primary-button compact" onClick={onPreview} disabled={!selectedQueue}>
              <Zap size={15} /> Preview
            </button>
          </div>
          <pre className="api-output">{previewResult}</pre>
        </Panel>
        <Panel title="Strategy Checklist" action="Missing pieces">
          <Checklist items={data.strategyChecks} />
        </Panel>
      </section>
      <section className="bottom-grid">
        <InsightList data={data} />
        <ExecutionLanes data={data} />
      </section>
      <section className="single-grid">
        <EntryGateBoard data={data} />
      </section>
    </>
  );
}

function AccountScreen({ data }: { data: DashboardData }) {
  const liveProviders = data.account.providerStatus.filter((provider) => provider.status === "live").length;
  return (
    <>
      <section className="account-hero screen-section">
        <div className="account-balance">
          <div>
            <span className="desk-kicker">
              <span className={data.account.walletAddress ? "pulse on" : "pulse"} />
              Live account
            </span>
            <h2>{formatSol(data.account.solBalance)}</h2>
            <p>{data.account.walletAddress ? shortAddress(data.account.walletAddress) : "Add SOLANA_PUBLIC_KEY to show live balance, token accounts, and account trade history."}</p>
          </div>
          <div className="balance-facts">
            <span>Recent trades <strong>{data.account.recentTrades.length}</strong></span>
            <span>Token balances <strong>{data.account.tokenHoldings.length}</strong></span>
            <span>Providers live <strong>{liveProviders}/{data.account.providerStatus.length}</strong></span>
          </div>
        </div>
        <ProviderMesh data={data} />
      </section>

      <section className="account-grid screen-section">
        <Panel title="Token Balances" action="SPL accounts">
          <TokenHoldings data={data} />
        </Panel>
        <Panel title="Recent Trade Tape" action="Helius swaps">
          <TradeTape data={data} />
        </Panel>
      </section>

      <section className="single-grid screen-section">
        <Panel title="API Coverage" action="What is wired">
          <ProviderTable data={data} />
        </Panel>
      </section>
    </>
  );
}

function WalletsScreen({ data, selectedWallet, onSelectWallet }: { data: DashboardData; selectedWallet?: WalletRow; onSelectWallet: (address: string) => void }) {
  return (
    <>
      <section className="wallet-overview screen-section">
        {data.wallets.slice(0, 3).map((wallet) => (
          <button className={selectedWallet?.address === wallet.address ? "wallet-card selected" : "wallet-card"} key={wallet.address} onClick={() => onSelectWallet(wallet.address)}>
            <span>{wallet.label}</span>
            <strong>{wallet.score}</strong>
            <small>{Math.round(wallet.winRate * 100)}% win · {wallet.closedTrades} closed</small>
          </button>
        ))}
      </section>
      <section className="split-grid screen-section">
        <Panel title="Winning Wallet Leaderboard" action="Risk-adjusted">
          <WalletTable wallets={data.wallets} selectedWallet={selectedWallet} onSelectWallet={onSelectWallet} />
        </Panel>
        <Panel title="Wallet Decision Trail" action={selectedWallet?.source ?? "No wallet"}>
          {selectedWallet ? <WalletDetail wallet={selectedWallet} /> : <EmptyState text="No wallet selected." />}
        </Panel>
      </section>
    </>
  );
}

function CopyScreen({
  data,
  selectedQueue,
  onSelectQueue,
  onPreview,
  onSend,
  previewResult,
  sendResult
}: {
  data: DashboardData;
  selectedQueue?: CopyQueueItem;
  onSelectQueue: (id: string) => void;
  onPreview: () => void;
  onSend: () => void;
  previewResult: string;
  sendResult: string;
}) {
  return (
    <>
      <section className="single-grid screen-section">
        <ExecutionLanes data={data} />
      </section>
      <section className="split-grid screen-section">
        <Panel title="Copy-Trade Queue" action="Live signals">
          <CopyQueue queue={data.queue} selectedQueue={selectedQueue} onSelectQueue={onSelectQueue} />
        </Panel>
        <Panel title="Execution Preview" action={selectedQueue?.token ?? "No signal"}>
          {selectedQueue ? <SignalDetail data={data} item={selectedQueue} onPreview={onPreview} onSend={onSend} previewResult={previewResult} sendResult={sendResult} /> : <EmptyState text="No signal selected." />}
        </Panel>
      </section>
      <section className="single-grid screen-section">
        <EntryGateBoard data={data} />
      </section>
    </>
  );
}

function RadarScreen({ data, onScan, scanResult }: { data: DashboardData; onScan: () => void; scanResult: string }) {
  return (
    <>
      <section className="single-grid screen-section">
        <OpportunityFunnel data={data} />
      </section>
      <section className="bottom-grid screen-section">
        <Panel title="Launch Feed" action="PumpPortal / DEX">
          <LaunchFeed data={data} />
        </Panel>
        <Panel title="Venue Matrix" action="Execution map">
          <VenueMatrix data={data} />
          <div className="api-card">
            <button className="primary-button compact" onClick={onScan}>
              <Radar size={15} /> Run live scan
            </button>
            <pre className="api-output">{scanResult}</pre>
          </div>
        </Panel>
      </section>
    </>
  );
}

function PositionsScreen({
  data,
  onPreviewExit,
  onSendExit,
  exitResult
}: {
  data: DashboardData;
  onPreviewExit: (position: Position) => void;
  onSendExit: (position: Position) => void;
  exitResult: string;
}) {
  return (
    <section className="main-grid screen-section">
      <Panel title="Open Positions" action="Auto-exit watched">
        <Positions data={data} onPreviewExit={onPreviewExit} onSendExit={onSendExit} />
        <pre className="api-output">{exitResult}</pre>
      </Panel>
      <Panel title="Exit Rules" action="Capital protection">
        <div className="exit-rules">
          <Rule label="Hard stop" value="-18%" detail="Recommend selling 100% when the tracked entry breaks the stop." />
          <Rule label="Take profit" value="+45%" detail="Recommend scaling out 50% when the first target is reached." />
          <Rule label="Runner trail" value="+90%" detail="Recommend a smaller scale-out and trailing the rest." />
          <Rule label="Unknown price" value="Manual" detail="No automated exit when entry or live price is missing." />
        </div>
      </Panel>
    </section>
  );
}

function ExecutionScreen({ data }: { data: DashboardData }) {
  return (
    <>
      <section className="main-grid screen-section">
        <Panel title="Execution Records" action={`${data.executions.length} tracked`}>
          <ExecutionRecords data={data} />
        </Panel>
        <Panel title="Entry Gate Stack" action="Before send">
          <EntryGateBoard data={data} compact />
        </Panel>
      </section>
      <section className="single-grid screen-section">
        <Panel title="Exit Autopilot" action="Recommendations only">
          <ExitPlanTable data={data} />
        </Panel>
      </section>
    </>
  );
}

function RiskScreen({ data, onKillSwitch, onCopyEnabled }: { data: DashboardData; onKillSwitch: (enabled: boolean) => void; onCopyEnabled: (enabled: boolean) => void }) {
  return (
    <>
      <section className="main-grid screen-section">
        <Panel title="Risk Governor" action={data.status.killSwitch ? "Kill switch active" : "Ready"}>
          <RiskStack data={data} />
          <div className="risk-actions">
            <button className="danger-button" onClick={() => onKillSwitch(!data.status.killSwitch)}>
              <AlertTriangle size={16} /> {data.status.killSwitch ? "Release kill switch" : "Hit kill switch"}
            </button>
            <button className="ghost-button" onClick={() => onCopyEnabled(false)}>
              <Pause size={16} /> Pause entries
            </button>
          </div>
        </Panel>
        <Panel title="Policy Gates" action="Before every copy">
          <Checklist items={data.strategyChecks} />
        </Panel>
      </section>
      <section className="single-grid">
        <GuardrailGrid data={data} />
      </section>
    </>
  );
}

function AuditScreen({ data }: { data: DashboardData }) {
  return (
    <section className="single-grid screen-section">
      <Panel title="Decision Audit Log" action="Every block counts">
        <div className="audit-list">
          {data.audit.map((event) => (
            <div className={`audit-row ${event.severity}`} key={event.id}>
              <span>{event.time}</span>
              <b>{event.actor}</b>
              <p>{event.message}</p>
            </div>
          ))}
        </div>
      </Panel>
    </section>
  );
}

function EquityChart({ data }: { data: DashboardData }) {
  return (
    <div className="chart-wrap">
      <ResponsiveContainer width="100%" height={250}>
        <AreaChart data={data.equityCurve} margin={{ left: 0, right: 10, top: 10, bottom: 0 }}>
          <defs>
            <linearGradient id="equityFill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#48f2a6" stopOpacity={0.42} />
              <stop offset="100%" stopColor="#48f2a6" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#243039" strokeDasharray="3 5" />
          <XAxis dataKey="time" stroke="#8ea19a" tickLine={false} axisLine={false} />
          <YAxis stroke="#8ea19a" tickLine={false} axisLine={false} width={42} />
          <Tooltip contentStyle={{ background: "#11161a", border: "1px solid #243039", borderRadius: 8, color: "#edf4ef" }} />
          <Area type="monotone" dataKey="equity" stroke="#48f2a6" fill="url(#equityFill)" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function ProviderMesh({ data }: { data: DashboardData }) {
  return (
    <div className="provider-mesh">
      {data.account.providerStatus.map((provider) => (
        <div className={`provider-node ${provider.status}`} key={provider.id}>
          <span>{provider.status}</span>
          <strong>{provider.label}</strong>
          <small>{provider.latencyMs ? `${provider.latencyMs}ms · ${provider.detail}` : provider.detail}</small>
        </div>
      ))}
    </div>
  );
}

function TokenHoldings({ data }: { data: DashboardData }) {
  if (data.account.tokenHoldings.length === 0) {
    return <EmptyState text="No token balances loaded yet." />;
  }

  return (
    <div className="holding-table">
      <div className="holding-row table-head">
        <span>Mint</span>
        <span>Amount</span>
        <span>Decimals</span>
      </div>
      {data.account.tokenHoldings.map((holding) => (
        <div className="holding-row" key={`${holding.account}-${holding.mint}`}>
          <code>{shortAddress(holding.mint)}</code>
          <strong>{formatAmount(holding.amountText)}</strong>
          <span>{holding.decimals}</span>
        </div>
      ))}
    </div>
  );
}

function TradeTape({ data }: { data: DashboardData }) {
  if (data.account.recentTrades.length === 0) {
    return <EmptyState text="No parsed account trades loaded yet." />;
  }

  return (
    <div className="trade-tape">
      <div className="trade-row table-head">
        <span>Time</span>
        <span>Side</span>
        <span>Token</span>
        <span>USD</span>
        <span>Signature</span>
      </div>
      {data.account.recentTrades.map((trade, index) => (
        <div className="trade-row" key={`${trade.signature ?? trade.tokenAddress}-${trade.timestamp}-${index}`}>
          <span>{ageLabel(trade.timestamp)}</span>
          <b className={trade.side === "buy" ? "green" : "red"}>{trade.side}</b>
          <span>
            <strong>{trade.symbol}</strong>
            <code>{shortAddress(trade.tokenAddress)}</code>
          </span>
          <strong>${trade.usdValue.toLocaleString()}</strong>
          <code>{trade.signature ? shortAddress(trade.signature) : "n/a"}</code>
        </div>
      ))}
    </div>
  );
}

function ProviderTable({ data }: { data: DashboardData }) {
  return (
    <div className="provider-table">
      {data.account.providerStatus.map((provider) => (
        <div className={`provider-row ${provider.status}`} key={provider.id}>
          <StatusDot status={provider.status === "live" ? "live" : provider.status === "error" || provider.status === "missing" ? "blocked" : "watch"} />
          <div>
            <strong>{provider.label}</strong>
            <span>{provider.detail}</span>
          </div>
          <b>{provider.status}</b>
        </div>
      ))}
    </div>
  );
}

function CommandSignalStrip({ data }: { data: DashboardData }) {
  return (
    <section className="command-signal-strip">
      {data.commandSignals.map((signal) => (
        <div className={`command-signal ${signal.tone}`} key={signal.id}>
          <span>{signal.label}</span>
          <strong>{signal.value}</strong>
          <small>{signal.detail}</small>
        </div>
      ))}
    </section>
  );
}

function OpportunityFunnel({ data }: { data: DashboardData }) {
  return (
    <div className="desk-panel">
      <div className="panel-header compact-header">
        <h2>Opportunity Funnel</h2>
        <span>Launch to execution</span>
      </div>
      <div className="funnel-list">
        {data.opportunityStages.map((stage) => (
          <div className="funnel-row" key={stage.id}>
            <div>
              <strong>{stage.label}</strong>
              <span>{stage.detail}</span>
            </div>
            <b>{stage.count}</b>
            <div className="mini-bar">
              <div style={{ width: `${stage.quality}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ExecutionLanes({ data }: { data: DashboardData }) {
  return (
    <Panel title="Execution Lanes" action="Queue state">
      <div className="lane-grid">
        {data.executionLanes.map((lane) => (
          <div className={`lane-card ${lane.status}`} key={lane.id}>
            <span>{lane.label}</span>
            <strong>{lane.count}</strong>
            <small>{lane.detail}</small>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function EntryGateBoard({ data, compact = false }: { data: DashboardData; compact?: boolean }) {
  const gated = data.queue.filter((item) => item.entryGate);
  if (gated.length === 0) {
    return (
      <Panel title="Entry Gates" action="Waiting">
        <EmptyState text="No live entry-gate results yet." />
      </Panel>
    );
  }

  return (
    <Panel title="Entry Gates" action={`${gated.filter((item) => item.entryGate?.status === "pass").length} passed`}>
      <div className={compact ? "gate-grid compact-gates" : "gate-grid"}>
        {gated.slice(0, compact ? 2 : 4).map((item) => (
          <div className={`gate-card ${item.entryGate?.status}`} key={`${item.id}-gate`}>
            <div className="gate-card-head">
              <div>
                <strong>{item.token}</strong>
                <code>{shortAddress(item.tokenAddress)}</code>
              </div>
              <GateStatusChip status={item.entryGate?.status ?? "review"} />
            </div>
            <div className="decision-grid">
              <span>Gate score <strong>{item.entryGate?.score ?? 0}</strong></span>
              <span>Slippage <strong>{item.entryGate?.recommendedSlippagePercent ? `${item.entryGate.recommendedSlippagePercent}%` : "hold"}</strong></span>
              <span>Liquidity <strong>{item.entryGate?.market ? `$${Math.round(item.entryGate.market.liquidityUsd).toLocaleString()}` : "pending"}</strong></span>
              <span>Market <strong>{item.entryGate?.market ? `${item.entryGate.market.score}/100` : "n/a"}</strong></span>
            </div>
            <div className="gate-checks">
              {item.entryGate?.checks.slice(0, compact ? 3 : 5).map((check) => (
                <div className={`gate-check ${check.status}`} key={`${item.id}-${check.id}`}>
                  <span>{check.label}</span>
                  <small>{check.detail}</small>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function ExecutionRecords({ data }: { data: DashboardData }) {
  if (data.executions.length === 0) {
    return <EmptyState text="No live execution records in this session." />;
  }

  return (
    <div className="execution-table">
      <div className="execution-row table-head">
        <span>Time</span>
        <span>Side</span>
        <span>Token</span>
        <span>Status</span>
        <span>Signature</span>
      </div>
      {data.executions.map((record) => (
        <div className={`execution-row ${record.status}`} key={record.id}>
          <span>{ageLabel(record.time)}</span>
          <b className={record.side === "buy" ? "green" : "red"}>{record.side}</b>
          <code>{shortAddress(record.tokenAddress)}</code>
          <ExecutionStatus status={record.status} />
          {record.signature ? (
            <a href={record.explorerUrl} target="_blank" rel="noreferrer">
              {shortAddress(record.signature)}
            </a>
          ) : (
            <span>n/a</span>
          )}
        </div>
      ))}
    </div>
  );
}

function ExitPlanTable({ data }: { data: DashboardData }) {
  const positionsWithPlans = data.positions.filter((position) => position.exitPlan);
  if (positionsWithPlans.length === 0) {
    return <EmptyState text="No positions with exit plans yet." />;
  }

  return (
    <div className="exit-plan-table">
      {positionsWithPlans.map((position) => (
        <div className={`exit-plan-row ${position.exitPlan?.action}`} key={`${position.tokenAddress}-exit-plan`}>
          <div>
            <strong>{position.token}</strong>
            <code>{shortAddress(position.tokenAddress)}</code>
          </div>
          <ExitActionBadge action={position.exitPlan?.action ?? "hold"} />
          <span>{position.exitPlan?.pnlPct === null ? "P/L n/a" : `${position.exitPlan?.pnlPct}%`}</span>
          <span>{position.exitPlan?.recommendedSellPercent ? `${position.exitPlan.recommendedSellPercent}% sell` : "no sell"}</span>
          <small>{position.exitPlan?.reason}</small>
        </div>
      ))}
    </div>
  );
}

function InsightList({ data }: { data: DashboardData }) {
  return (
    <Panel title="Bot Intelligence" action="Operator notes">
      <div className="insight-list">
        {data.intelligenceInsights.map((insight) => (
          <div className={`insight-card ${insight.priority}`} key={insight.id}>
            <span>{insight.priority}</span>
            <strong>{insight.title}</strong>
            <p>{insight.detail}</p>
            <small>{insight.action}</small>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function GuardrailGrid({ data }: { data: DashboardData }) {
  return (
    <Panel title="Safety Architecture" action="Before scaling size">
      <div className="guardrail-grid">
        {data.guardrails.map((guardrail) => (
          <div className={`guardrail-card ${guardrail.status}`} key={guardrail.id}>
            <span>{guardrail.status}</span>
            <strong>{guardrail.label}</strong>
            <small>{guardrail.detail}</small>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function VenueMatrix({ data }: { data: DashboardData }) {
  return (
    <div className="venue-list">
      {data.venues.map((venue) => (
        <div className="venue-row" key={venue.venue}>
          <StatusDot status={venue.status} />
          <div>
            <strong>{venue.venue}</strong>
            <span>{venue.chain} · {venue.discovery}</span>
          </div>
          <small>{venue.execution}</small>
          <b>{venue.latencyMs ? `${venue.latencyMs}ms` : "n/a"}</b>
        </div>
      ))}
    </div>
  );
}

function RiskStack({ data }: { data: DashboardData }) {
  return (
    <div className="risk-stack">
      <RiskBar label="Max SOL / trade" value={data.risk.maxSolPerTrade > 0 ? (data.risk.plannedSol / data.risk.maxSolPerTrade) * 100 : 0} detail={`${data.risk.plannedSol.toFixed(3)} / ${data.risk.maxSolPerTrade.toFixed(3)} SOL planned`} />
      <RiskBar label="Fee reserve" value={data.account.solBalance ? (data.risk.feeReserveSol / data.account.solBalance) * 100 : 0} detail={`${data.risk.feeReserveSol.toFixed(3)} SOL kept for fees and exits`} />
      <RiskBar label="Entry room" value={data.risk.canOpenNewTrade ? 100 : 0} detail={`${data.risk.availableForEntriesSol.toFixed(3)} SOL available after reserve`} />
      <RiskBar label="Daily loss limit" value={(data.risk.dailyDrawdownUsd / data.risk.dailyLossLimitUsd) * 100} detail={`$${data.risk.dailyDrawdownUsd} drawdown against $${data.risk.dailyLossLimitUsd} stop`} />
      <RiskBar label="Open positions" value={(data.risk.openPositions / data.risk.maxOpenPositions) * 100} detail={`${data.risk.openPositions} / ${data.risk.maxOpenPositions} active slots`} />
      <RiskBar label="Wallet quality floor" value={86} detail={`min score ${data.risk.minWalletScore}, min closed trades ${data.risk.minClosedTrades}`} />
      <div className={data.status.killSwitch ? "kill-switch active" : "kill-switch"}>
        <AlertTriangle size={18} />
        <div>
          <strong>{data.status.killSwitch ? "Kill switch active" : "Kill switch ready"}</strong>
          <span>Hard breaches block new copy trades and expose exits first.</span>
        </div>
      </div>
    </div>
  );
}

function WalletTable({ wallets, selectedWallet, onSelectWallet }: { wallets: WalletRow[]; selectedWallet?: WalletRow; onSelectWallet: (address: string) => void }) {
  return (
    <div className="wallet-table">
      <div className="table-head wallet-row">
        <span>Wallet</span>
        <span>Score</span>
        <span>Win</span>
        <span>Trades</span>
        <span>Status</span>
      </div>
      {wallets.map((wallet) => (
        <button className={selectedWallet?.address === wallet.address ? "wallet-row selected" : "wallet-row"} key={wallet.address} onClick={() => onSelectWallet(wallet.address)}>
          <span>
            <strong>{wallet.label}</strong>
            <code>{wallet.address}</code>
          </span>
          <span>{wallet.score}</span>
          <span>{Math.round(wallet.winRate * 100)}%</span>
          <span>{wallet.closedTrades}</span>
          <StatusChip ok={wallet.copyEligible} />
        </button>
      ))}
    </div>
  );
}

function WalletDetail({ wallet }: { wallet: WalletRow }) {
  return (
    <div className="wallet-detail">
      <div className="score-ring">
        <span>{wallet.score}</span>
        <small>copy score</small>
      </div>
      <div className="detail-stats">
        <span>Realized PnL <strong>${wallet.realizedPnlUsd.toLocaleString()}</strong></span>
        <span>Average return <strong>{wallet.averageReturnPct}%</strong></span>
        <span>Max drawdown <strong>{wallet.maxDrawdownPct}%</strong></span>
        <span>Avg hold <strong>{wallet.averageHoldMinutes}m</strong></span>
      </div>
      <ul className="reason-list">
        {wallet.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </div>
  );
}

function CopyQueue({ queue, selectedQueue, onSelectQueue }: { queue: CopyQueueItem[]; selectedQueue?: CopyQueueItem; onSelectQueue: (id: string) => void }) {
  return (
    <div className="queue-list">
      {queue.map((item) => (
        <button className={selectedQueue?.id === item.id ? "queue-row selected" : "queue-row"} key={item.id} onClick={() => onSelectQueue(item.id)}>
          <div>
            <strong>{item.token}</strong>
            <span>{item.venue} · {item.detectedAgo}</span>
          </div>
          <ActionBadge action={item.action} />
          <span>{item.entryGate ? `${item.entryGate.score}/100 gate` : item.solAmount ? `${item.solAmount.toFixed(3)} SOL` : "no trade"}</span>
        </button>
      ))}
    </div>
  );
}

function SignalDetail({
  data,
  item,
  onPreview,
  onSend,
  previewResult,
  sendResult
}: {
  data: DashboardData;
  item: CopyQueueItem;
  onPreview: () => void;
  onSend: () => void;
  previewResult: string;
  sendResult: string;
}) {
  const canSend = data.status.copyEnabled && !data.status.killSwitch && data.risk.canOpenNewTrade && item.action === "copy" && item.entryGate?.status !== "review" && item.entryGate?.status !== "block";
  return (
    <div className="signal-detail">
      <div className="signal-header">
        <div>
          <strong>{item.token}</strong>
          <code>{item.tokenAddress}</code>
        </div>
        <ActionBadge action={item.action} />
      </div>
      <div className="decision-grid">
        <span>Source <strong>{item.sourceWallet}</strong></span>
        <span>Confidence <strong>{Math.round(item.confidence * 100)}%</strong></span>
        <span>Risk <strong>{item.risk}</strong></span>
        <span>Size <strong>{item.solAmount.toFixed(3)} SOL</strong></span>
      </div>
      {item.entryGate ? (
        <div className={`gate-summary ${item.entryGate.status}`}>
          <GateStatusChip status={item.entryGate.status} />
          <span>{item.entryGate.reasons[0]}</span>
        </div>
      ) : null}
      <ul className="reason-list">
        {item.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <button className="primary-button compact" onClick={onPreview}>
        <Zap size={15} /> Build preview
      </button>
      <button className="danger-button compact" onClick={onSend} disabled={!canSend}>
        <CircleDollarSign size={15} /> Send micro buy
      </button>
      <pre className="api-output">{previewResult}</pre>
      <pre className="api-output">{sendResult}</pre>
    </div>
  );
}

function LaunchFeed({ data }: { data: DashboardData }) {
  return (
    <div className="launch-feed">
      {data.launches.map((launch) => (
        <div className="launch-row" key={launch.id}>
          <span className={`dot ${launch.status}`} />
          <div>
            <strong>{launch.token}</strong>
            <span>{launch.venue} · {launch.ageSeconds}s · ${launch.liquidityUsd.toLocaleString()} liq</span>
          </div>
          <b>{launch.matchedWallets}</b>
        </div>
      ))}
    </div>
  );
}

function Positions({ data, onPreviewExit, onSendExit }: { data: DashboardData; onPreviewExit: (position: Position) => void; onSendExit: (position: Position) => void }) {
  return (
    <div className="positions">
      {data.positions.map((position) => (
        <div className="position-row expanded" key={position.tokenAddress}>
          <div>
            <strong>{position.token}</strong>
            <span>{position.venue} · {position.age} · {position.sourceWallet}</span>
          </div>
          <b className={position.pnlPct >= 0 ? "green" : "red"}>{position.pnlPct > 0 ? "+" : ""}{position.pnlPct}%</b>
          <small>{position.entrySol} SOL</small>
          <small>stop {position.stopPct}%</small>
          <small>target +{position.takeProfitPct}%</small>
          <ExitActionBadge action={position.exitPlan?.action ?? "hold"} />
          <button className="ghost-button compact" onClick={() => onPreviewExit(position)}>Preview exit</button>
          <button className="danger-button compact" onClick={() => onSendExit(position)}>
            Sell {position.exitPlan?.recommendedSellPercent || 100}%
          </button>
        </div>
      ))}
      {data.positions.length === 0 ? <EmptyState text="No open token balances in the bot wallet." /> : null}
    </div>
  );
}

function Checklist({ items }: { items: DashboardData["strategyChecks"] }) {
  return (
    <div className="checklist">
      {items.map((item) => (
        <div className={`check-row ${item.status}`} key={item.id}>
          {item.status === "pass" ? <CheckCircle2 size={16} /> : item.status === "fail" ? <XCircle size={16} /> : <AlertTriangle size={16} />}
          <div>
            <strong>{item.label}</strong>
            <span>{item.detail}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function Rule({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rule-row">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function Metric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone: "good" | "warn" | "info" }) {
  return (
    <div className={`metric ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function Panel({ title, action, children }: { title: string; action: string; children: React.ReactNode }) {
  return (
    <section className="panel">
      <header className="panel-header">
        <h2>{title}</h2>
        <span>{action}</span>
      </header>
      {children}
    </section>
  );
}

function RiskBar({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="risk-bar">
      <div>
        <span>{label}</span>
        <small>{detail}</small>
      </div>
      <div className="bar-track">
        <div style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
    </div>
  );
}

function StatusChip({ ok }: { ok: boolean }) {
  return <span className={ok ? "status ok" : "status blocked"}>{ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}{ok ? "eligible" : "blocked"}</span>;
}

function ActionBadge({ action }: { action: "copy" | "block" | "review" }) {
  return <span className={`action ${action}`}>{action === "copy" ? <CircleDollarSign size={14} /> : action === "block" ? <XCircle size={14} /> : <BarChart3 size={14} />}{action}</span>;
}

function GateStatusChip({ status }: { status: "pass" | "review" | "block" }) {
  return <span className={`action ${status === "pass" ? "copy" : status}`}>{status}</span>;
}

function ExecutionStatus({ status }: { status: DashboardData["executions"][number]["status"] }) {
  const className = status === "confirmed" || status === "sent" ? "copy" : status === "failed" ? "block" : "review";
  return <span className={`action ${className}`}>{status.replace("_", " ")}</span>;
}

function ExitActionBadge({ action }: { action: NonNullable<Position["exitPlan"]>["action"] | "hold" }) {
  const className = action === "sell_now" ? "block" : action === "preview_sell" || action === "price_unknown" ? "review" : "copy";
  const label = action === "sell_now" ? "sell now" : action === "preview_sell" ? "scale out" : action === "price_unknown" ? "price n/a" : "hold";
  return <span className={`action ${className}`}>{label}</span>;
}

function ApiPill({ status }: { status: ApiStatus }) {
  return <span className={`api-pill ${status}`}>{status === "online" ? "API online" : status === "offline" ? "API offline" : "API connecting"}</span>;
}

function StatusDot({ status }: { status: "live" | "watch" | "blocked" }) {
  return <span className={`dot ${status === "live" ? "watch" : status}`} />;
}

function EmptyState({ text }: { text: string }) {
  return <div className="empty-state"><Eye size={18} /> {text}</div>;
}

function formatSol(value: number | null | undefined) {
  return typeof value === "number" ? `${value.toFixed(value >= 10 ? 2 : 4)} SOL` : "Not wired";
}

function shortAddress(value: string) {
  if (value.length <= 12) return value;
  return `${value.slice(0, 5)}...${value.slice(-4)}`;
}

function ageLabel(timestamp: string) {
  const ageMs = Date.now() - Date.parse(timestamp);
  if (!Number.isFinite(ageMs) || ageMs < 0) return "now";
  const minutes = Math.floor(ageMs / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function formatAmount(value: string) {
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return number.toLocaleString(undefined, { maximumFractionDigits: number > 100 ? 0 : 4 });
}

createRoot(document.getElementById("root")!).render(<App />);
