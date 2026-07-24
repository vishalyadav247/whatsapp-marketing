import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useFindMany } from "@gadgetinc/react";
import { api } from "../api";
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  InlineGrid,
  InlineStack,
  Page,
  SkeletonDisplayText,
  Text,
} from "@shopify/polaris";
import { TrendChart } from "../components/TrendChart";

const CONTACTED_STATUSES = ["sending", "sent", "queued", "delivered", "read"];
const CHART_DAYS = 14;

const CHART_SERIES = [
  { key: "abandoned", label: "Abandoned checkouts", color: "#2a78d6" },
  { key: "recovered", label: "Recovered orders", color: "#eb6834" },
  { key: "confirmed", label: "Confirmed orders", color: "#1baf7a" },
];

// Every status gets its own badge tone, and the bar is painted with the hex
// that matches that tone's hue (Polaris ProgressBar only supports 4 tones, so
// bars are custom-drawn — see StatusBar). Only the two error states share the
// red family, differentiated by light vs strong.
const STATUS_ROWS = [
  { status: "pending", tone: "attention", barColor: "#e3b505" },
  { status: "scheduled", tone: "warning", barColor: "#e07b1a" },
  { status: "sending", tone: "info", barColor: "#64a4e8" },
  { status: "sent", tone: "info-strong", barColor: "#1f6fd9" },
  { status: "queued", tone: "magic", barColor: "#8051d6" },
  { status: "delivered", tone: "success", barColor: "#3fa878" },
  { status: "read", tone: "success-strong", barColor: "#0c7a4d" },
  { status: "failed", tone: "critical-strong", barColor: "#c5280c" },
  { status: "sending error", tone: "critical", barColor: "#e85c4a" },
  { status: "cancelled", tone: undefined, barColor: "#8c9196" },
];

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const money = (n) => `₹${inr.format(Math.round(n))}`;

function timeAgo(value) {
  if (!value) return "—";
  const diffMs = Date.now() - new Date(value).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// Progress bar that can take any color, so it always matches its badge's hue
// (Polaris ProgressBar is limited to 4 fixed tones).
function StatusBar({ percent, color }) {
  return (
    <div
      style={{
        background: "var(--p-color-bg-fill-tertiary, #e3e3e3)",
        borderRadius: "var(--p-border-radius-full, 999px)",
        height: "8px",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: `${Math.max(0, Math.min(100, percent))}%`,
          background: color,
          height: "100%",
          borderRadius: "inherit",
          transition: "width 300ms ease",
        }}
      />
    </div>
  );
}

function StatTile({ label, value, sub, loading }) {
  return (
    <Card>
      <BlockStack gap="150">
        <Text variant="bodySm" tone="subdued" as="p">
          {label}
        </Text>
        {loading ? (
          <SkeletonDisplayText size="medium" />
        ) : (
          <Text variant="headingXl" as="p">
            {value}
          </Text>
        )}
        {!loading && sub ? (
          <Text variant="bodySm" tone="subdued" as="p">
            {sub}
          </Text>
        ) : null}
      </BlockStack>
    </Card>
  );
}

export default function Index() {
  const navigate = useNavigate();

  // Fixed once per mount so re-renders don't refetch with a new timestamp
  const [since] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  });

  const [{ data: checkouts, fetching: checkoutsFetching, error: checkoutsError }] =
    useFindMany(api.shopifyCheckout, {
      first: 250,
      sort: { createdAt: "Descending" },
      select: {
        id: true,
        name: true,
        email: true,
        customerName: true,
        totalPrice: true,
        whatsappStatus: true,
        createdAt: true,
      },
    });

  const [{ data: orders, fetching: ordersFetching, error: ordersError }] =
    useFindMany(api.shopifyOrder, {
      first: 250,
      sort: { createdAt: "Descending" },
      filter: { createdAt: { greaterThanOrEqual: since } },
      select: {
        id: true,
        name: true,
        totalPrice: true,
        orderStatus: true,
        orderWhatsappStatus: true,
        createdAt: true,
      },
    });

  const loading = checkoutsFetching || ordersFetching;
  const error = checkoutsError || ordersError;

  const stats = useMemo(() => {
    const open = checkouts ? [...checkouts] : [];
    const allOrders = orders ? [...orders] : [];
    const recovered = allOrders.filter((o) => o.orderStatus === "recovered");
    const confirmed = allOrders.filter((o) => o.orderStatus === "confirmed");
    const confirmedRevenue = confirmed.reduce(
      (sum, o) => sum + (parseFloat(o.totalPrice) || 0),
      0
    );

    const atRisk = open.reduce((sum, c) => sum + (parseFloat(c.totalPrice) || 0), 0);
    const contacted = open.filter((c) =>
      CONTACTED_STATUSES.includes(c.whatsappStatus)
    );
    const confirmedDelivery = open.filter((c) =>
      ["delivered", "read"].includes(c.whatsappStatus)
    ).length;
    const recoveredRevenue = recovered.reduce(
      (sum, o) => sum + (parseFloat(o.totalPrice) || 0),
      0
    );
    // Recovered checkouts are deleted from the DB, so every recovered order
    // also represents a reminder that was sent.
    const remindersSent = contacted.length + recovered.length;
    const recoveryRate = remindersSent
      ? Math.round((recovered.length / remindersSent) * 100)
      : null;

    const statusCounts = {};
    for (const c of open) {
      const key = c.whatsappStatus || "pending";
      statusCounts[key] = (statusCounts[key] || 0) + 1;
    }

    return {
      open,
      recovered,
      confirmed,
      confirmedRevenue,
      allOrders,
      atRisk,
      confirmedDelivery,
      recoveredRevenue,
      remindersSent,
      recoveryRate,
      statusCounts,
    };
  }, [checkouts, orders]);

  const chartData = useMemo(() => {
    const days = [];
    for (let i = CHART_DAYS - 1; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      days.push({
        key: d.toDateString(),
        label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
        abandoned: 0,
        recovered: 0,
        confirmed: 0,
      });
    }
    const byKey = Object.fromEntries(days.map((d) => [d.key, d]));
    for (const c of stats.open) {
      const bucket = byKey[new Date(c.createdAt).toDateString()];
      if (bucket) bucket.abandoned += 1;
    }
    for (const o of stats.recovered) {
      const bucket = byKey[new Date(o.createdAt).toDateString()];
      if (bucket) bucket.recovered += 1;
    }
    for (const o of stats.confirmed) {
      const bucket = byKey[new Date(o.createdAt).toDateString()];
      if (bucket) bucket.confirmed += 1;
    }
    return days;
  }, [stats]);

  const isEmpty =
    !loading && stats.open.length === 0 && stats.allOrders.length === 0;

  return (
    <Page
      title="Overview"
      subtitle="Recover abandoned checkouts with AI-powered WhatsApp reminders"
    >
      <BlockStack gap="400">
        {error && (
          <Banner tone="critical" title="Couldn't load dashboard data">
            <p>{error.message}</p>
          </Banner>
        )}

        <InlineGrid columns={{ xs: 1, sm: 2, lg: 4 }} gap="400">
          <StatTile
            label="Open abandoned checkouts"
            value={String(stats.open.length)}
            sub={`${money(stats.atRisk)} value at risk`}
            loading={checkoutsFetching}
          />
          <StatTile
            label="WhatsApp reminders sent"
            value={String(stats.remindersSent)}
            sub={`${stats.confirmedDelivery} confirmed delivered or read`}
            loading={loading}
          />
          <StatTile
            label="Recovered orders"
            value={String(stats.recovered.length)}
            sub="Last 30 days"
            loading={ordersFetching}
          />
          <StatTile
            label="Recovered revenue"
            value={money(stats.recoveredRevenue)}
            sub={
              stats.recoveryRate != null
                ? `${stats.recoveryRate}% recovery rate`
                : "No reminders sent yet"
            }
            loading={ordersFetching}
          />
        </InlineGrid>

        <InlineGrid columns={{ xs: 1, md: "2fr 1fr" }} gap="400">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="300">
                <Text variant="headingMd" as="h2">
                  Activity — last {CHART_DAYS} days
                </Text>
                <TrendChart
                  data={chartData}
                  series={CHART_SERIES}
                  ariaLabel={`Daily abandoned checkouts, recovered orders, and confirmed orders for the last ${CHART_DAYS} days`}
                />
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="300">
                <Text variant="headingMd" as="h2">
                  Order outcomes
                </Text>
                <Text variant="bodySm" tone="subdued" as="p">
                  {stats.allOrders.length} order{stats.allOrders.length === 1 ? "" : "s"} in the
                  last 30 days
                </Text>
                {stats.allOrders.length === 0 ? (
                  <Text variant="bodyMd" tone="subdued" as="p">
                    No orders yet in this period.
                  </Text>
                ) : (
                  <BlockStack gap="300">
                    {[
                      {
                        key: "confirmed",
                        label: "Confirmed",
                        tone: "info",
                        barColor: "#1f6fd9",
                        count: stats.confirmed.length,
                        revenue: stats.confirmedRevenue,
                      },
                      {
                        key: "recovered",
                        label: "Recovered",
                        tone: "success",
                        barColor: "#0c7a4d",
                        count: stats.recovered.length,
                        revenue: stats.recoveredRevenue,
                      },
                    ].map((row) => {
                      const pct = Math.round((row.count / stats.allOrders.length) * 100);
                      return (
                        <BlockStack gap="100" key={row.key}>
                          <InlineStack align="space-between" blockAlign="center">
                            <Badge tone={row.tone}>{row.label}</Badge>
                            <Text variant="bodySm" tone="subdued" as="span">
                              {row.count} · {money(row.revenue)}
                            </Text>
                          </InlineStack>
                          <StatusBar percent={pct} color={row.barColor} />
                        </BlockStack>
                      );
                    })}
                  </BlockStack>
                )}
              </BlockStack>
            </Card>
          </BlockStack>

          <Card>
            <BlockStack gap="300">
              <Text variant="headingMd" as="h2">
                WhatsApp delivery status
              </Text>
              <Text variant="bodySm" tone="subdued" as="p">
                Across {stats.open.length} open abandoned checkout
                {stats.open.length === 1 ? "" : "s"}
              </Text>
              {stats.open.length === 0 ? (
                <Text variant="bodyMd" tone="subdued" as="p">
                  Nothing to report — no open abandoned checkouts.
                </Text>
              ) : (
                <BlockStack gap="300">
                  {STATUS_ROWS.filter(
                    (row) => stats.statusCounts[row.status]
                  ).map((row) => {
                    const count = stats.statusCounts[row.status];
                    const pct = Math.round((count / stats.open.length) * 100);
                    return (
                      <BlockStack gap="100" key={row.status}>
                        <InlineStack align="space-between" blockAlign="center">
                          <Badge tone={row.tone}>{row.status}</Badge>
                          <Text variant="bodySm" tone="subdued" as="span">
                            {count} · {pct}%
                          </Text>
                        </InlineStack>
                        <StatusBar percent={pct} color={row.barColor} />
                      </BlockStack>
                    );
                  })}
                </BlockStack>
              )}
            </BlockStack>
          </Card>
        </InlineGrid>

        <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
          <Card>
            <BlockStack gap="300">
              <InlineStack align="space-between" blockAlign="center">
                <Text variant="headingMd" as="h2">
                  Latest abandoned checkouts
                </Text>
                <Button
                  variant="plain"
                  onClick={() => navigate("/checkouts/abandoned")}
                >
                  View all
                </Button>
              </InlineStack>
              {stats.open.length === 0 ? (
                <Text variant="bodyMd" tone="subdued" as="p">
                  No abandoned checkouts right now. 🎉
                </Text>
              ) : (
                <BlockStack gap="200">
                  {stats.open.slice(0, 5).map((c) => (
                    <Box
                      key={c.id}
                      paddingBlockStart="100"
                      paddingBlockEnd="100"
                      borderBlockEndWidth="025"
                      borderColor="border-secondary"
                    >
                      <InlineStack align="space-between" blockAlign="center" gap="200">
                        <BlockStack gap="050">
                          <Text variant="bodyMd" fontWeight="semibold" as="p">
                            {c.customerName || c.email || c.name || c.id}
                          </Text>
                          <Text variant="bodySm" tone="subdued" as="p">
                            {c.totalPrice != null ? money(parseFloat(c.totalPrice) || 0) : "—"}{" "}
                            · {timeAgo(c.createdAt)}
                          </Text>
                        </BlockStack>
                        {c.whatsappStatus && (
                          <Badge
                            tone={
                              ["delivered", "read"].includes(c.whatsappStatus)
                                ? "success"
                                : ["failed", "sending error"].includes(c.whatsappStatus)
                                ? "critical"
                                : ["pending", "scheduled"].includes(c.whatsappStatus)
                                ? "attention"
                                : "info"
                            }
                          >
                            {c.whatsappStatus}
                          </Badge>
                        )}
                      </InlineStack>
                    </Box>
                  ))}
                </BlockStack>
              )}
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="300">
              <InlineStack align="space-between" blockAlign="center">
                <Text variant="headingMd" as="h2">
                  Recently recovered orders
                </Text>
                <Button
                  variant="plain"
                  onClick={() => navigate("/checkouts/recovered")}
                >
                  View all
                </Button>
              </InlineStack>
              {stats.recovered.length === 0 ? (
                <Text variant="bodyMd" tone="subdued" as="p">
                  No recovered orders in the last 30 days yet. Once a customer
                  completes a checkout after receiving a WhatsApp reminder, it
                  shows up here.
                </Text>
              ) : (
                <BlockStack gap="200">
                  {stats.recovered.slice(0, 5).map((o) => (
                    <Box
                      key={o.id}
                      paddingBlockStart="100"
                      paddingBlockEnd="100"
                      borderBlockEndWidth="025"
                      borderColor="border-secondary"
                    >
                      <InlineStack align="space-between" blockAlign="center" gap="200">
                        <BlockStack gap="050">
                          <Text variant="bodyMd" fontWeight="semibold" as="p">
                            {o.name || o.id}
                          </Text>
                          <Text variant="bodySm" tone="subdued" as="p">
                            {o.totalPrice != null ? money(parseFloat(o.totalPrice) || 0) : "—"}{" "}
                            · {timeAgo(o.createdAt)}
                          </Text>
                        </BlockStack>
                        <Badge tone="success">recovered</Badge>
                      </InlineStack>
                    </Box>
                  ))}
                </BlockStack>
              )}
            </BlockStack>
          </Card>
        </InlineGrid>

        {isEmpty && (
          <Card>
            <BlockStack gap="300">
              <Text variant="headingMd" as="h2">
                How it works
              </Text>
              <BlockStack gap="200">
                <Text variant="bodyMd" as="p">
                  1. When a customer abandons a checkout, the app captures it and
                  resolves their name and phone number.
                </Text>
                <Text variant="bodyMd" as="p">
                  2. An AI-personalized WhatsApp reminder with a recovery link is
                  sent automatically, and delivery status is tracked from sent
                  through read.
                </Text>
                <Text variant="bodyMd" as="p">
                  3. If the customer completes their purchase, the order is marked
                  as recovered and counts toward your recovered revenue.
                </Text>
              </BlockStack>
              <InlineStack>
                <Button variant="primary" onClick={() => navigate("/checkouts")}>
                  Go to checkouts
                </Button>
              </InlineStack>
            </BlockStack>
          </Card>
        )}
      </BlockStack>
    </Page>
  );
}
