import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { S3Event } from "aws-lambda";
import { toJsonLines, validateCsv } from "./validate";

// The SDK reads AWS_ENDPOINT_URL by itself. LocalStack sets it inside the Lambda;
// on real AWS it is unset. Path-style addressing is only needed for a custom endpoint.
const s3 = new S3Client({ forcePathStyle: Boolean(process.env.AWS_ENDPOINT_URL) });

/** "incoming/orders.csv" -> "incoming/orders" */
function stripCsvExtension(key: string): string {
  return key.replace(/\.csv$/i, "");
}

export async function handler(event: S3Event): Promise<void> {
  const outputBucket = process.env.OUTPUT_BUCKET;
  if (!outputBucket) throw new Error("OUTPUT_BUCKET environment variable is not set");

  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    // S3 event keys are URL-encoded, with spaces sent as "+".
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));

    const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const csvText = (await object.Body?.transformToString("utf-8")) ?? "";

    const { cleanRows, summary } = validateCsv(csvText);
    const baseKey = stripCsvExtension(key);
    const cleanKey = `clean/${baseKey}.jsonl`;
    const reportKey = `reports/${baseKey}.report.json`;

    if (summary.status === "processed") {
      await s3.send(
        new PutObjectCommand({
          Bucket: outputBucket,
          Key: cleanKey,
          Body: toJsonLines(cleanRows),
          ContentType: "application/x-ndjson",
        }),
      );
    }

    const report = {
      source: { bucket, key },
      generated_at: new Date().toISOString(),
      clean_output: summary.status === "processed" ? { bucket: outputBucket, key: cleanKey } : null,
      ...summary,
    };
    await s3.send(
      new PutObjectCommand({
        Bucket: outputBucket,
        Key: reportKey,
        Body: `${JSON.stringify(report, null, 2)}\n`,
        ContentType: "application/json",
      }),
    );

    console.log(
      JSON.stringify({
        source: `s3://${bucket}/${key}`,
        status: summary.status,
        rows_read: summary.rows_read,
        rows_accepted: summary.rows_accepted,
        rows_rejected: summary.rows_rejected,
        report: `s3://${outputBucket}/${reportKey}`,
      }),
    );
  }
}
