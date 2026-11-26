// Public settings. The OAuth client ID and Picker API key are not secrets.
window.APP_CONFIG = {
  googleClientId: "1018863696965-np77av63b1l6hdfk63t2h0lkmnnelte9.apps.googleusercontent.com",
  googleDriveApiKey: "AIzaSyBav-jQflfQ8mHj0uJQbRywUebqvQpGIn8",

  sheets: {
    // Normalized rows are appended to this tab with these columns.
    transactionTab: "Transactions",
    transactionHeaders: ["Date", "Description", "Amount", "Category", "Source"],

    // Each group is summed from the first tab that exists in the workbook.
    // Add more groups here without changing any JS.
    summaryGroups: [
      { key: "current", label: "Current account", tabs: ["Current Account", "Current Accounts", "Current"] },
      { key: "savings", label: "Savings", tabs: ["Savings", "Savings Accounts"] },
      { key: "investments", label: "Investments", tabs: ["Investments", "Investment"] },
      { key: "pension", label: "Pension", tabs: ["Pensions", "Pension"] }
    ]
  }
};
