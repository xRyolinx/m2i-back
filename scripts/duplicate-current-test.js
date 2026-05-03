require('dotenv/config');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const DUPLICATE_COUNT = 6;

async function main() {
  const product = await prisma.product.findFirst({
    orderBy: { id: 'asc' },
    include: {
      tests: {
        take: 1,
        orderBy: { createdAt: 'desc' },
        include: {
          entries: { orderBy: [{ type: 'asc' }, { levelPercentage: 'asc' }, { repetitionIndex: 'asc' }] },
          levelConcentrations: { orderBy: [{ type: 'asc' }, { levelPercentage: 'asc' }] },
        },
      },
    },
  });

  if (!product) {
    console.log('No product found.');
    return;
  }

  const sourceTest = product.tests[0];
  if (!sourceTest) {
    console.log(`No test found for product ${product.id}.`);
    return;
  }

  const createdTests = [];

  for (let index = 0; index < DUPLICATE_COUNT; index += 1) {
    const clonedTest = await prisma.$transaction(async (tx) => {
      const createdTest = await tx.validationTest.create({
        data: {
          productId: sourceTest.productId,
          analystName: sourceTest.analystName,
          standardSignal: sourceTest.standardSignal,
          standardConc: sourceTest.standardConc,
          purityPercent: sourceTest.purityPercent,
          volumetricFlaskVolume: sourceTest.volumetricFlaskVolume,
          additionalDilutionFactor: sourceTest.additionalDilutionFactor,
          labTemperature: sourceTest.labTemperature,
          labHumidity: sourceTest.labHumidity,
          isOptimized: sourceTest.isOptimized,
          optimizationNote: sourceTest.optimizationNote,
        },
      });

      if (sourceTest.entries.length > 0) {
        await tx.testEntry.createMany({
          data: sourceTest.entries.map((entry) => ({
            testId: createdTest.id,
            type: entry.type,
            levelPercentage: entry.levelPercentage,
            repetitionIndex: entry.repetitionIndex,
            peWeight: entry.peWeight,
            signalYi: entry.signalYi,
            seriesIndex: entry.seriesIndex,
          })),
        });
      }

      if (sourceTest.levelConcentrations.length > 0) {
        await tx.testLevelConcentration.createMany({
          data: sourceTest.levelConcentrations.map((level) => ({
            testId: createdTest.id,
            type: level.type,
            levelPercentage: level.levelPercentage,
            realConcentration: level.realConcentration,
          })),
        });
      }

      return createdTest;
    });

    createdTests.push(clonedTest.id);
  }

  console.log(`Duplicated test ${sourceTest.id} ${DUPLICATE_COUNT} times for product ${product.id}.`);
  console.log(createdTests.join('\n'));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
