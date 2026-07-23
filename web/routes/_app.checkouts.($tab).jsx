import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useFindMany } from "@gadgetinc/react";
import { api } from "../api";
import {
  Badge,
  Banner,
  Box,
  Card,
  EmptySearchResult,
  IndexFilters,
  IndexTable,
  Link,
  Page,
  Text,
  useIndexResourceState,
  useSetIndexFiltersMode,
} from "@shopify/polaris";

const TAB_KEYS = ["orders", "abandoned", "recovered"];
const PAGE_SIZE = 25;

function getWhatsappTone(status) {
  switch ((status || "").toLowerCase()) {
    case "delivered":
      return "success";
    case "sent":
      return "info";
    case "failed":
    case "sending error":
      return "critical";
    case "pending":
      return "attention";
    case "read":
    case "queued":
    default:
      return undefined;
  }
}

function getFinancialTone(status) {
  switch ((status || "").toLowerCase()) {
    case "paid":
      return "success";
    case "refunded":
      return "critical";
    case "pending":
      return "attention";
    default:
      return undefined;
  }
}

function getFulfillmentTone(status) {
  switch ((status || "").toLowerCase()) {
    case "fulfilled":
      return "success";
    case "partial":
      return "attention";
    default:
      return undefined;
  }
}

export default function Checkouts() {
  const navigate = useNavigate();
  const { tab } = useParams();
  const [queryValue, setQueryValue] = useState("");
  // Stack of `after` cursors; the top is the current page, empty = first page
  const [cursorStack, setCursorStack] = useState([]);
  const { mode, setMode } = useSetIndexFiltersMode();

  const selectedTab = Math.max(0, TAB_KEYS.indexOf(tab));

  // Reset search + pagination whenever the tab changes, including changes
  // driven by nav-menu links or browser history (not just tab clicks).
  // Adjusting state during render ensures the stale cursor never reaches a
  // query for a different model.
  const [prevTab, setPrevTab] = useState(selectedTab);
  if (prevTab !== selectedTab) {
    setPrevTab(selectedTab);
    setQueryValue("");
    setCursorStack([]);
  }

  const cursor = prevTab === selectedTab ? cursorStack[cursorStack.length - 1] : undefined;

  const handleTabSelect = (tabIndex) => {
    navigate(tabIndex === 0 ? "/checkouts" : `/checkouts/${TAB_KEYS[tabIndex]}`, {
      replace: true,
    });
  };

  const handleQueryChange = (value) => {
    setQueryValue(value);
    setCursorStack([]);
  };

  const [{ data: abandoned, fetching: abandonedFetching, error: abandonedError }] = useFindMany(
    api.shopifyCheckout,
    {
      sort: { createdAt: "Descending" },
      search: queryValue || undefined,
      first: PAGE_SIZE,
      after: cursor,
      select: {
        id: true,
        name: true,
        email: true,
        customerName: true,
        customerPhone: true,
        whatsappStatus: true,
        totalPrice: true,
        buyerAcceptsMarketing: true,
        createdAt: true,
        noteAttributes: true,
        note: true,
      },
      pause: selectedTab !== 1,
    }
  );

  const [{ data: orders, fetching: ordersFetching, error: ordersError }] = useFindMany(
    api.shopifyOrder,
    {
      sort: { createdAt: "Descending" },
      search: queryValue || undefined,
      first: PAGE_SIZE,
      after: cursor,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        totalPrice: true,
        financialStatus: true,
        fulfillmentStatus: true,
        orderStatus: true,
        orderWhatsappStatus: true,
        shopifyCreatedAt: true,
      },
      pause: selectedTab !== 0,
    }
  );

  const [{ data: recoveredOrders, fetching: recoveredFetching, error: recoveredError }] = useFindMany(
    api.shopifyOrder,
    {
      sort: { createdAt: "Descending" },
      filter: { orderStatus: { equals: "recovered" } },
      search: queryValue || undefined,
      first: PAGE_SIZE,
      after: cursor,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        totalPrice: true,
        financialStatus: true,
        fulfillmentStatus: true,
        orderStatus: true,
        orderWhatsappStatus: true,
        shopifyCreatedAt: true,
      },
      pause: selectedTab !== 2,
    }
  );

  const activeData =
    selectedTab === 0 ? orders : selectedTab === 1 ? abandoned : recoveredOrders;
  const activeFetching =
    selectedTab === 0 ? ordersFetching : selectedTab === 1 ? abandonedFetching : recoveredFetching;
  const activeError =
    selectedTab === 0 ? ordersError : selectedTab === 1 ? abandonedError : recoveredError;

  const { selectedResources, allResourcesSelected, handleSelectionChange } =
    useIndexResourceState(activeData ?? []);

  const tabs = [
    { content: "Orders", id: "tab-orders" },
    { content: "Abandoned", id: "tab-abandoned" },
    { content: "Recovered", id: "tab-recovered" },
  ];

  const abandonedRowMarkup = (abandoned ?? []).map((checkout, index) => {
    // Mirrors the backend's URL resolution in shopifyCheckout/actions/update.js
    const breezeCheckoutUrl =
      checkout.noteAttributes?.find((attr) => attr.name === "breeze_checkout_url")
        ?.value ||
      checkout.noteAttributes?.find(
        (attr) => attr.name === "breeze_abandoned_checkout_url"
      )?.value ||
      (typeof checkout.note === "string" && checkout.note.startsWith("http")
        ? checkout.note
        : null);

    return (
      <IndexTable.Row
        id={checkout.id}
        key={checkout.id}
        selected={selectedResources.includes(checkout.id)}
        position={index}
      >
        <IndexTable.Cell>
          <Text variant="bodyMd" fontWeight="bold" as="span">
            {checkout.name || checkout.id}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>{checkout.customerName || "—"}</IndexTable.Cell>
        <IndexTable.Cell>{checkout.customerPhone || "—"}</IndexTable.Cell>
        <IndexTable.Cell>{checkout.email || "—"}</IndexTable.Cell>
        <IndexTable.Cell>
          {checkout.totalPrice != null ? `₹${checkout.totalPrice}` : "—"}
        </IndexTable.Cell>
        <IndexTable.Cell>
          {checkout.whatsappStatus ? (
            <Badge tone={getWhatsappTone(checkout.whatsappStatus)}>
              {checkout.whatsappStatus}
            </Badge>
          ) : (
            "—"
          )}
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Badge tone={checkout.buyerAcceptsMarketing ? "success" : "subdued"}>
            {checkout.buyerAcceptsMarketing ? "Yes" : "No"}
          </Badge>
        </IndexTable.Cell>
        <IndexTable.Cell>
          {checkout.createdAt ? new Date(checkout.createdAt).toLocaleString() : "—"}
        </IndexTable.Cell>
        <IndexTable.Cell>
          {breezeCheckoutUrl ? (
            <Link
              url={breezeCheckoutUrl}
              external
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              Recovery URL
            </Link>
          ) : (
            "—"
          )}
        </IndexTable.Cell>
      </IndexTable.Row>
    );
  });

  function buildOrdersRowMarkup(ordersData) {
    return (ordersData ?? []).map((order, index) => {
      const financialLabel = order.financialStatus
        ? order.financialStatus.charAt(0).toUpperCase() + order.financialStatus.slice(1)
        : "—";
      const fulfillmentLabel = order.fulfillmentStatus
        ? order.fulfillmentStatus.charAt(0).toUpperCase() + order.fulfillmentStatus.slice(1)
        : "Unfulfilled";
      const orderStatusTone =
        order.orderStatus === "recovered"
          ? "success"
          : order.orderStatus === "confirmed"
          ? "info"
          : "subdued";
      const orderStatusLabel =
        order.orderStatus === "recovered"
          ? "Recovered"
          : order.orderStatus === "confirmed"
          ? "Confirmed"
          : order.orderStatus;

      return (
        <IndexTable.Row
          id={order.id}
          key={order.id}
          selected={selectedResources.includes(order.id)}
          position={index}
        >
          <IndexTable.Cell>
            <Text variant="bodyMd" fontWeight="bold" as="span">
              {order.name || order.id}
            </Text>
          </IndexTable.Cell>
          <IndexTable.Cell>{order.email || "—"}</IndexTable.Cell>
          <IndexTable.Cell>{order.phone || "—"}</IndexTable.Cell>
          <IndexTable.Cell>
            {order.totalPrice != null ? `₹${order.totalPrice}` : "—"}
          </IndexTable.Cell>
          <IndexTable.Cell>
            <Badge tone={getFinancialTone(order.financialStatus)}>{financialLabel}</Badge>
          </IndexTable.Cell>
          <IndexTable.Cell>
            <Badge tone={getFulfillmentTone(order.fulfillmentStatus)}>{fulfillmentLabel}</Badge>
          </IndexTable.Cell>
          <IndexTable.Cell>
            <Badge tone={orderStatusTone}>{orderStatusLabel}</Badge>
          </IndexTable.Cell>
          <IndexTable.Cell>
            {order.orderWhatsappStatus ? (
              <Badge tone={getWhatsappTone(order.orderWhatsappStatus)}>
                {order.orderWhatsappStatus}
              </Badge>
            ) : (
              "—"
            )}
          </IndexTable.Cell>
          <IndexTable.Cell>
            {order.shopifyCreatedAt
              ? new Date(order.shopifyCreatedAt).toLocaleString()
              : "—"}
          </IndexTable.Cell>
        </IndexTable.Row>
      );
    });
  }

  const activeResourceName =
    selectedTab === 1
      ? { singular: "checkout", plural: "checkouts" }
      : { singular: "order", plural: "orders" };

  const activeHeadings =
    selectedTab === 1
      ? [
          { title: "Checkout" },
          { title: "Customer" },
          { title: "Phone" },
          { title: "Email" },
          { title: "Total" },
          { title: "WhatsApp" },
          { title: "Marketing" },
          { title: "Created" },
          { title: "Recovery URL" },
        ]
      : [
          { title: "Order" },
          { title: "Email" },
          { title: "Phone" },
          { title: "Total" },
          { title: "Payment" },
          { title: "Fulfillment" },
          { title: "Status" },
          { title: "WhatsApp" },
          { title: "Date" },
        ];

  const activeRowMarkup =
    selectedTab === 1
      ? abandonedRowMarkup
      : selectedTab === 0
      ? buildOrdersRowMarkup(orders)
      : buildOrdersRowMarkup(recoveredOrders);

  const emptyStateCopy =
    selectedTab === 1
      ? {
          title: "No abandoned checkouts",
          description: "Abandoned checkouts appear here as soon as Shopify reports them.",
        }
      : selectedTab === 2
      ? {
          title: "No recovered orders yet",
          description:
            "Orders completed after a WhatsApp reminder was sent will show up here.",
        }
      : {
          title: "No orders yet",
          description: "New orders from your store will show up here.",
        };

  return (
    <Page
      title="Checkouts"
      subtitle="Orders, abandoned carts, and WhatsApp recovery status"
      fullWidth
    >
      {activeError && (
        <Box paddingBlockEnd="400">
          <Banner tone="critical" title="Couldn't load this list">
            <p>{activeError.message}</p>
          </Banner>
        </Box>
      )}
      <Card padding="0">
        <IndexFilters
          queryValue={queryValue}
          onQueryChange={handleQueryChange}
          onQueryClear={() => handleQueryChange("")}
          tabs={tabs}
          selected={selectedTab}
          onSelect={handleTabSelect}
          mode={mode}
          setMode={setMode}
          filters={[]}
          onClearAll={() => handleQueryChange("")}
        />
        <IndexTable
          resourceName={activeResourceName}
          itemCount={activeData?.length ?? 0}
          selectedItemsCount={allResourcesSelected ? "All" : selectedResources.length}
          onSelectionChange={handleSelectionChange}
          loading={activeFetching}
          headings={activeHeadings}
          emptyState={
            <EmptySearchResult
              title={queryValue ? "No results found" : emptyStateCopy.title}
              description={
                queryValue
                  ? "Try changing the search term or clearing it."
                  : emptyStateCopy.description
              }
              withIllustration
            />
          }
          pagination={{
            hasNext: !!activeData?.hasNextPage,
            hasPrevious: cursorStack.length > 0,
            onNext: () => {
              if (activeData?.endCursor) {
                setCursorStack((stack) => [...stack, activeData.endCursor]);
              }
            },
            onPrevious: () => setCursorStack((stack) => stack.slice(0, -1)),
          }}
        >
          {activeRowMarkup}
        </IndexTable>
      </Card>
    </Page>
  );
}
