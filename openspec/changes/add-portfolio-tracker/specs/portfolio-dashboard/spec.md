# Spec Delta

## Purpose

Presents the portfolio to its single user in a browser on the same machine: net worth, holdings, allocation, fixed deposits and history, kept current while the page is open.

## ADDED Requirements

### Requirement: Local access only
The dashboard SHALL be reachable only from the machine it runs on. It SHALL NOT accept connections from other devices and SHALL NOT require the user to log in to the dashboard itself.

#### Scenario: Opened on the same machine
- **WHEN** the user opens the dashboard address in a browser on the machine running the app
- **THEN** the dashboard loads without asking for a dashboard login

#### Scenario: Opened from another device
- **WHEN** another device on the same network tries to open the dashboard
- **THEN** the connection is refused

### Requirement: Net worth summary
The dashboard SHALL show total net worth in rupees, the day's change as a rupee amount and a percentage, and total profit or loss against invested amount. Gains and losses SHALL be distinguishable by more than colour alone.

#### Scenario: Summary displayed
- **WHEN** the dashboard loads with a valued portfolio
- **THEN** net worth, day change and total profit or loss are shown in Indian number format

#### Scenario: Loss on the day
- **WHEN** the day's change is negative
- **THEN** it is shown with a minus sign or a down indicator as well as its colour

### Requirement: Holdings table
The dashboard SHALL list every market holding with its name, source, asset type, quantity, average buy price, current price, current value in rupees, day change, and profit or loss. The user SHALL be able to sort by any numeric column and filter by source or asset type. US holdings SHALL also show their dollar price.

#### Scenario: Sort by profit and loss
- **WHEN** the user sorts the table by profit or loss
- **THEN** holdings are ordered by that column, and choosing it again reverses the order

#### Scenario: Filter to US ETFs
- **WHEN** the user filters by the US ETF asset type
- **THEN** only US ETF holdings are listed, each with both dollar price and rupee value

### Requirement: Allocation view
The dashboard SHALL show the allocation of net worth by asset type, by geography and by class, each with rupee amounts and percentages.

#### Scenario: Allocation displayed
- **WHEN** the dashboard loads with a valued portfolio
- **THEN** the three allocation splits are shown with each segment's amount and percentage

### Requirement: Fixed deposit view
The dashboard SHALL list fixed deposits with bank, principal, rate, current value, maturity date, maturity value and days to maturity, and SHALL provide the controls to add, edit and delete a deposit. Matured deposits SHALL be visibly marked.

#### Scenario: Deposit maturing soon
- **WHEN** a deposit matures within 30 days
- **THEN** it is highlighted as maturing soon

#### Scenario: Deposit added from the dashboard
- **WHEN** the user adds a deposit through the dashboard
- **THEN** it appears in the list and net worth updates without reloading the page

### Requirement: Net worth history chart
The dashboard SHALL chart net worth over time from the recorded daily snapshots, with a choice of period (one month, three months, one year, all). Days with no snapshot SHALL NOT be drawn as if they had a value.

#### Scenario: Period changed
- **WHEN** the user selects the one-year period
- **THEN** the chart shows the snapshots from the last year

#### Scenario: Too little history
- **WHEN** fewer than two snapshots exist
- **THEN** the chart area explains that history builds up from daily use

### Requirement: Automatic refresh while open
While the dashboard is open, displayed prices and derived figures SHALL update about once a minute without a page reload, and the dashboard SHALL offer a control to refresh immediately. The system SHALL NOT fetch prices on a timer while no dashboard is open.

#### Scenario: Prices update on their own
- **WHEN** the dashboard has been open for more than a minute during market hours
- **THEN** the displayed prices, values and net worth have updated without a reload

#### Scenario: Dashboard closed
- **WHEN** no dashboard page is open
- **THEN** no timed price fetches are made

### Requirement: Show source status and data freshness
The dashboard SHALL show, for each source, whether it is connected, needs sign-in or is failing, with the time of its last successful sync, and SHALL show when prices were last updated. Stale or incomplete figures SHALL be visibly marked wherever they appear.

#### Scenario: Zerodha needs sign-in
- **WHEN** the Zerodha session has expired and cannot be renewed
- **THEN** the dashboard shows that Zerodha needs sign-in, with a control to sign in
- **AND** Zerodha holdings are shown from the last sync and marked stale

#### Scenario: Net worth incomplete
- **WHEN** net worth excludes an unpriced holding
- **THEN** the net worth figure is marked as incomplete and names what is missing

### Requirement: First-run state
With no sources connected and no deposits recorded, the dashboard SHALL explain how to begin and offer controls to connect Zerodha, connect Tickertape, and add a fixed deposit.

#### Scenario: Fresh install
- **WHEN** the dashboard is opened for the first time
- **THEN** it shows the three starting actions instead of empty tables
