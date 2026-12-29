// Prints what the guide test found. The test runs inside the Workers runtime, which has no console here.
export default class {
  onTestCaseResult(test) { for (const line of test.meta().report ?? []) console.log(line) }
}
