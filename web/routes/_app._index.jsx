import { useNavigate } from "react-router";
import { Page, Text, Button, BlockStack, Card } from "@shopify/polaris";

export default function Index() {
  const navigate = useNavigate();

  return (
    <Page>
      <BlockStack gap="500">
        <Text variant="headingXl" as="h1">AI-Powered Abandoned Checkout</Text>
        <Card>
          <BlockStack gap="400">
            <Text variant="bodyLg" as="p">
              Automatically recover lost revenue by sending AI-generated, personalized messages to customers who abandoned their checkouts. Monitor abandoned checkouts, track recovery performance, and let AI craft the perfect message to bring customers back.
            </Text>
            <Button variant="primary" onClick={() => navigate("/checkouts")}>
              View Checkouts
            </Button>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}