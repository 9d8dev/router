import { redirect } from "next/navigation";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Header } from "@/components/parts/header";
import { getEndpointById } from "@/lib/data/endpoints";
import SchemaTable from "@/components/groups/endpoints/schema-table";
import * as Craft from "@/components/craft/layout";
import { Separator } from "@/components/ui/separator";
import { Home } from "lucide-react";
import { PageWrapper } from "@/components/parts/page-wrapper";
import Image from "next/image";
import Icon from "@/public/icon.svg";
import CopyButton from "@/components/parts/copy-button";
import { generateShadcnForm } from "@/lib/helpers/generate-form";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getFormForEndpoint } from "@/lib/data/forms";
import { formsNavigationEnabled } from "@/lib/forms/feature-flags";
import { isEndpointSchemaCompatible } from "@/lib/forms/starters";

const pageData = {
  title: "Endpoint",
  description: "Schema details and posting instructions for your endpoint",
};

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // fetch endpoint
  const endpoint = await getEndpointById({ id });
  const attachedForm = await getFormForEndpoint({ endpointId: id });
  const { data: endpointData, serverError } = endpoint || {};

  // check for errors
  if (!endpointData || serverError) notFound();

  const schema = endpointData?.schema as GeneralSchema[];
  const endpointSupportsForm = isEndpointSchemaCompatible(schema);

  const url = `https://app.router.so/api/endpoints/${endpointData.id}`;

  //  ---------- TODO: make this into its own function ----------
  const formattedSchema = new Object() as { [key: string]: ValidationType };
  schema.forEach((field) => {
    formattedSchema[field.key] = field.value;
  });
  const schemaString = JSON.stringify(formattedSchema, null, 2);
  //  ---------------------------------------------------------

  const exampleCurl = `curl -X POST ${url} \\
  --header "Content-Type: application/json" \\
  --header "Authorization: Bearer ${endpointData?.token}" \\
  --data '${schemaString}'`;

  const exampleJs = `fetch("${url}", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer ${endpointData?.token}"
    },
    body: JSON.stringify(${schemaString})
  })`;

  const shadcnForm = generateShadcnForm(schema);

  return (
    <>
      <Breadcrumbs endpointId={endpointData.id} />
      <PageWrapper>
        <Header
          title={`${pageData?.title}: ${"`"}${endpointData?.name}${"`"}`}
        >{`${pageData?.description}`}</Header>
        {formsNavigationEnabled() &&
          (attachedForm?.data || endpointSupportsForm) && (
          <div className="mb-6 flex items-center justify-between rounded-lg border bg-background p-4">
            <div>
              <p className="text-sm font-medium">
                {attachedForm?.data
                  ? "This endpoint has a form"
                  : "Add a published presentation"}
              </p>
              <p className="text-xs text-muted-foreground">
                The endpoint URL and bearer-token API remain available either way.
              </p>
            </div>
            <Button asChild variant={attachedForm?.data ? "outline" : "default"}>
              <Link
                href={
                  attachedForm?.data
                    ? `/forms/${attachedForm.data.id}`
                    : `/forms/create?endpointId=${id}`
                }
              >
                {attachedForm?.data ? "Edit form" : "Build a form"}
              </Link>
            </Button>
          </div>
        )}
        <SchemaTable schema={schema} />
        <Craft.Main className="prose-md">
          <Separator />
          <h3>Posting Instructions</h3>
          <p>
            Use the following URL to post to the endpoint for:{" "}
            <span className="text-foreground">{endpointData?.name}</span>
          </p>
          <pre className="relative">
            {url}
            <CopyButton text={url} />
          </pre>

          <h3>Post via API POST Request</h3>
          <p>
            Send a POST request to the provided URL with the following body
            payload structure:
          </p>
          <pre className="relative">
            {schemaString} <CopyButton text={schemaString} />
          </pre>

          <p>Make sure to include the following API key as a header:</p>
          <pre className="relative">
            {endpointData?.token}{" "}
            <CopyButton text={endpointData?.token || ""} />
          </pre>

          <p>A sample CURL request would look like the following:</p>
          <pre className="relative">
            {exampleCurl} <CopyButton text={exampleCurl} />
          </pre>

          <p>
            A sample fetch request in JavaScript would look like the following:
          </p>
          <pre className="relative">
            {exampleJs} <CopyButton text={exampleJs} />
          </pre>

          <h3>Post via shadcn/ui Form</h3>
          <p>Install the Shadcn Form</p>
          <pre className="relative">
            {`npx shadcn-ui@latest add form`}{" "}
            <CopyButton text={`npx shadcn-ui@latest add form`} />
          </pre>
          <p>Your shadcn/ui form should look like this:</p>
          <pre className="relative">
            {shadcnForm} <CopyButton text={shadcnForm} />
          </pre>
          <Separator />
          {endpointData?.formEnabled && (
            <>
              <h3>Post via HTML Form</h3>
              <p>
                A native HTML form cannot send the bearer token this endpoint
                requires. Use the POST request above.
              </p>
              <Separator />
              <p className="text-sm text-muted-foreground">
                If a client does send that token, success and failure redirect
                to the URLs configured on this endpoint.
              </p>
              <p>Success and fail URLs for this endpoint:</p>
              <pre className="relative">
                {`Success URL: ${endpointData?.successUrl}`}{" "}
                <CopyButton text={`Success URL: ${endpointData?.successUrl}`} />
              </pre>
              <pre className="relative">
                {`Fail URL: ${endpointData?.failUrl}`}{" "}
                <CopyButton text={`Fail URL: ${endpointData?.failUrl}`} />
              </pre>
              <p className="text-red-400 text-xs">
                This request requires the same bearer token as the POST API.
                A browser form that cannot send that header is rejected.
              </p>
            </>
          )}
        </Craft.Main>
      </PageWrapper>
    </>
  );
}

function Breadcrumbs({ endpointId }: { endpointId: string }) {
  return (
    <Breadcrumb className="h-[67.63px] bg-muted/50 rounded-lg border flex items-center justify-between p-6">
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="/">Home</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink href="/endpoints">Endpoints</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage className="px-2 py-1 bg-background border rounded-sm">
            {endpointId}
          </BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
      <Image
        className="hover:animate-spin dark:invert"
        src={Icon}
        width={24}
        height={24}
        alt="Router.so Icon"
      />
    </Breadcrumb>
  );
}
