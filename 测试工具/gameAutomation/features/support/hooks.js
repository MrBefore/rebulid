import { After, Status } from "@cucumber/cucumber";

let passedScenarios = [];
let failedScenarios = [];

After(async function (scenario) {
  try {
    const steps = scenario.pickle.steps.map((pickleStep, index, allSteps) => {
      const testStep = scenario.testCase?.steps?.find(
        (step) => step.pickleStepId === pickleStep.id
      );
      let keyword;
      if (index > 0 && pickleStep.type === allSteps[index - 1].type) {
        keyword = "And ";
      } else {
        switch (pickleStep.type) {
          case "Context": keyword = "Given "; break;
          case "Action": keyword = "When "; break;
          case "Outcome": keyword = "Then "; break;
          default: keyword = pickleStep.keyword || "And ";
        }
      }
      return {
        keyword,
        text: pickleStep.text || "",
        result: {
          status: testStep?.result?.status || scenario.result.status,
          message: testStep?.result?.message || scenario.result.message,
        },
      };
    });

    if (scenario.result.status === Status.FAILED) {
      try {
        if (this.driver) {
          const screenshot = await this.driver.takeScreenshot();
          this.attach(screenshot, "image/png");
        }
      } catch (screenshotError) {
        console.error("Failed to take screenshot:", screenshotError);
      }
      failedScenarios.push({
        name: scenario.pickle.name,
        feature: scenario.gherkinDocument.feature.name,
        timestamp: new Date().toISOString(),
        error: scenario.result.message,
        steps,
      });
    } else if (scenario.result.status === Status.PASSED) {
      passedScenarios.push({
        name: scenario.pickle.name,
        feature: scenario.gherkinDocument.feature.name,
        timestamp: new Date().toISOString(),
        steps,
      });
    }
  } catch (error) {
    console.error("Error in After hook:", error);
  }
});

process.on("exit", () => {
  console.log("\n=== Test Execution Summary ===");
  console.log(`Total Scenarios: ${passedScenarios.length + failedScenarios.length}`);
  console.log(`Passed: ${passedScenarios.length}`);
  console.log(`Failed: ${failedScenarios.length}`);
  if (passedScenarios.length > 0) {
    console.log("\n✅✅✅ PASSED SCENARIOS:");
    passedScenarios.forEach((scenario, index) => {
      console.log(`\n#${index + 1}`);
      console.log(`Feature: ${scenario.feature}`);
      console.log(`Scenario: ${scenario.name}`);
      console.log(`Executed at: ${scenario.timestamp}`);
    });
  }
  if (failedScenarios.length > 0) {
    console.log("\n❌❌❌ FAILED SCENARIOS:");
    failedScenarios.forEach((scenario, index) => {
      console.log(`\n#${index + 1}`);
      console.log(`Feature: ${scenario.feature}`);
      console.log(`Scenario: ${scenario.name}`);
      console.log(`Error: ${scenario.error}`);
    });
  }
});