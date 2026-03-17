import "dotenv/config";
import axios from "axios";
import { v4 as uuidv4 } from "uuid";
import pkg from "@prisma/client";
import { cache } from "./cache.js";
const { PrismaClient } = pkg;
// const prisma = new PrismaClient();

let prisma;

if (!global.prisma) {
  global.prisma = new PrismaClient();
}
prisma = global.prisma;

function calculateDateDifference(storedDate) {
  // Get today's date
  const today = new Date();
  today.setHours(0, 0, 0, 0); // Set time to midnight for accurate comparison

  // Parse the stored date
  const stored = new Date(storedDate);
  stored.setHours(0, 0, 0, 0); // Set time to midnight for accurate comparison

  // Calculate the difference in milliseconds
  const differenceInMillis = today - stored;

  // Convert milliseconds to days
  const differenceInDays = Math.round(
    differenceInMillis / (1000 * 60 * 60 * 24)
  );

  return differenceInDays;
}

const delayExecution = async (delayInMs) => {
  return new Promise((resolve) => {
    console.log(`Delaying execution for ${delayInMs / 1000} seconds...`);
    setTimeout(resolve, delayInMs);
  });
};

export const handler = async (event) => {
  console.log("-------", event);
  // console.log(JSON.parse(event?.body));
  const eventData = event; //JSON.parse(event?.body);
  const uuid = uuidv4();
  const panRegex =
    /^[A-Za-z]{3}[PFCHABTLJGpfchabtljg]{1}[A-Za-z]{1}[0-9]{4}[A-Za-z]{1}$/;
  const { id_number } = eventData;

  if (!panRegex.test(id_number)) {
    return { statusCode: 400, body: { message: "Invalid Pan" } };
  }

  const cacheKey = `verification:${id_number}`;

  const cacheResponse = await cache(cacheKey, id_number);

  if (cacheResponse) {
    await delayExecution(10 * 1000); //Delay the API for 5 mins
  }

  //Check Data is present in DB or not
  const dbData = await prisma.customerVerification.findFirst({
    where: { id_number },
    orderBy: {
      created_at: "desc", // Sort by `created_at` in descending order to get the latest data
    },
  });
  console.log("-----", dbData);
  if (dbData) {
    if (dbData.status !== "Error") {
      return {
        statusCode: 200,
        body: {
          reference_id: dbData.reference_id,
          first_name: dbData.first_name,
          last_name: dbData.last_name,
          source: dbData.source,
          document_type: dbData.document_type,
          id_number: dbData.id_number,
          date_of_birth: dbData.date_of_birth,
        },
      };
    } else {
      const difference = calculateDateDifference(dbData.modified_at);
      if (difference <= 30) {
        return {
          statusCode: 200,
          body: {
            reference_id: dbData.reference_id,
            first_name: dbData.first_name,
            last_name: dbData.last_name,
            source: dbData.source,
            document_type: dbData.document_type,
            id_number: dbData.id_number,
            date_of_birth: dbData.date_of_birth,
          },
        };
      }
    }
  }

  let document_type = "PAN";
  let source = "DECENTRO";

  const requestBody = {
    reference_id: uuid,
    document_type: "PAN",
    id_number,
    consent: "Y",
    consent_purpose: "for loan application",
  };
  let configData = {
    method: "post",
    maxBodyLength: Infinity,
    url: process.env.URL,
    headers: {
      "Content-Type": "application/json",
      client_id: process.env.CLIENT_ID,
      client_secret: process.env.CLIENT_SECRET,
      module_secret: process.env.MODULE_SECRET,
    },
    data: requestBody,
  };
  console.log("-----configData", configData);
  try {
    const uuidUpdate = uuidv4();
    const response = await axios(configData);
    console.log("----", response.data);
    if (response.status === 200) {
      if (response.data?.error) {
        try {
          await prisma.customerVerification.create({
            data: {
              reference_id: uuid,
              document_type: document_type,
              id_number: id_number,
              source: source,
              message: response.data.error.message,
              status: "Error",
            },
          });
          await prisma.customerVerificationAudits.create({
            data: {
              reference_id: uuidUpdate,
              id_number: id_number,
              source: source,
              message: response.data.message,
              status: 500,
            },
          });
        } catch (e) {
          console.log({ warning: e.message });
        }
        return {
          statusCode: 500,
          body: JSON.stringify({ error: response.data.error.message }),
        };
      }
      try {
        if (dbData) {
          await prisma.customerVerification.update({
            where: { id_number: dbData.id_number },
            data: {
              source: source,
              first_name: response.data.kycResult.name.split(" ")[0],
              last_name: response.data.kycResult.name
                .split(" ")
                .slice(1)
                .join(" "),
              category: response.data.kycResult.category,
              message: response.data.message,
              status: response.data.status,
            },
          });
        } else {
          await prisma.customerVerification.create({
            data: {
              reference_id: uuid,
              document_type: document_type,
              id_number: id_number,
              source: source,
              first_name: response.data.kycResult.name.split(" ")[0],
              last_name: response.data.kycResult.name
                .split(" ")
                .slice(1)
                .join(" "),
              category: response.data.kycResult.category,
              message: response.data.message,
              status: response.data.status,
            },
          });
        }
        await prisma.customerVerificationAudits.create({
          data: {
            reference_id: uuidUpdate,
            id_number: id_number,
            source: source,
            message: response.data.message,
            status: 200,
          },
        });
        return {
          statusCode: 200,
          body: {
            reference_id: uuid,
            first_name: response.data.kycResult.name.split(" ")[0],
            last_name: response.data.kycResult.name
              .split(" ")
              .slice(1)
              .join(" "),
            source: source,
            document_type: document_type,
            id_number: id_number,
          },
        };
      } catch (e) {
        console.log({ warning: e.message });
        return {
          statusCode: 500,
          body: JSON.stringify({ error: e.message }),
        };
      }
    } else {
      try {
        await prisma.customerVerificationAudits.create({
          data: {
            reference_id: uuidUpdate,
            id_number: id_number,
            source: source,
            message: response.data.message,
            status: 500,
          },
        });
      } catch (e) {
        console.log("----AuditError", e.message);
      }
      return { statusCode: 500, body: JSON.stringify(response.data) };
    }
  } catch (e) {
    console.log("-----error", e.message);
    try {
      await prisma.customerVerificationAudits.create({
        data: {
          reference_id: uuid,
          id_number: id_number,
          source: source,
          message: e.message,
          status: 500,
        },
      });
    } catch (e) {
      console.log("----AuditError", e.message);
    }
    return { statusCode: 500, body: JSON.stringify({ error: e.message }) };
  }

  // finally {
  //   await prisma.$disconnect();
  // }
};

// handler({ id_number: "CBDPT3735P" });

// // Generate multiple concurrent requests with the same `id_number`
// const runConcurrently = async () => {
//   const id_number = "CBDPT3735P"; // Same ID number for all concurrent requests

//   try {
//     const promises = Array.from({ length: 3 }, () => handler({ id_number }));

//     // Wait for all the promises to resolve concurrently
//     const results = await Promise.all(promises);

//     // Handle the results after all handler calls have completed
//     results.forEach((result, index) => {
//       console.log(`Result for request ${index + 1}: `, result);
//     });
//   } catch (error) {
//     console.error("Error running requests concurrently:", error);
//   }
// };

// // Trigger the concurrent requests
// runConcurrently();
