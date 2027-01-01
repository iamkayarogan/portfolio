# Spec Delta

## Purpose

Defines how the dashboard adapts to the width of the window it is shown in, so that every view stays readable and operable without sideways scrolling.

## ADDED Requirements

### Requirement: No sideways page scrolling
The dashboard SHALL fit the window's width at every width from 320px to 1920px, so the page as a whole never scrolls sideways in any view or state.

#### Scenario: Narrow window
- **WHEN** the dashboard is shown in a 320px wide window with holdings and deposits present
- **THEN** every tab's content fits the window's width and the page has no horizontal scrollbar

#### Scenario: Long names
- **WHEN** a holding or bank name is longer than the space available
- **THEN** the name wraps onto further lines instead of widening the page

### Requirement: Stacked rows in narrow panels
The holdings and fixed deposit lists SHALL be shown as a table when their panel is wide enough for every column, and as one stacked block per row, each value beside its column label, when it is not. Both forms SHALL show the same values, badges and actions.

#### Scenario: Holdings in a narrow window
- **WHEN** the holdings view is shown in a 480px wide window
- **THEN** each holding is a stacked block showing its name, source and type, and its class, quantity, average cost, last price, invested amount, current value, profit or loss, net change and day change with their labels, and no sideways scrolling is needed to read them

#### Scenario: Holdings in a wide window
- **WHEN** the holdings view is shown in a 1280px wide window
- **THEN** holdings are shown as a table with one column per value

#### Scenario: Deposits in a narrow window
- **WHEN** the fixed deposits view is shown in a 480px wide window
- **THEN** each deposit is a stacked block with its labelled values and its edit and delete actions

#### Scenario: Assistive technology
- **WHEN** a screen reader reads a stacked row
- **THEN** each value is announced with its column label

### Requirement: Sorting without column headers
The stacked form of the holdings list SHALL offer a control to choose the sort column and direction, giving the same orderings as the table's column headers.

#### Scenario: Sort in the stacked form
- **WHEN** the user picks "P&L, highest first" in the stacked holdings view
- **THEN** the blocks are ordered by profit / loss, descending

#### Scenario: Sort carries across forms
- **WHEN** the user sorts by day change in the table and then narrows the window until rows stack
- **THEN** the stacked rows keep the day change ordering

### Requirement: Side panel beside the view
When the portfolio has at least one holding or deposit and the window is 1280px or wider, the dashboard SHALL show a side panel with net worth and search beside the chosen view, with the view menu along the top. In narrower windows the net worth and search SHALL sit above the view menu.

#### Scenario: Narrow window
- **WHEN** the dashboard is shown in a 768px wide window
- **THEN** net worth and search are above the view menu

#### Scenario: First run
- **WHEN** nothing is connected and no deposits exist
- **THEN** the setup steps are shown without a side panel or view menu

### Requirement: Key figures on the first screen
In a 1440 by 900 window, net worth, the view menu and at least the first two holdings SHALL be visible without scrolling.

#### Scenario: Laptop screen with data
- **WHEN** the dashboard with holdings is opened in a 1440 by 900 window
- **THEN** net worth, today's change, the view menu and the first two holdings are visible without scrolling

### Requirement: Decorative graphic yields to content
The first-run graphic SHALL be hidden when the window is narrower than 900px, and its absence SHALL remove no information, since the setup steps name the same sources.

#### Scenario: Narrow window
- **WHEN** the first-run screen is shown in a 600px wide window
- **THEN** the graphic is not shown and the setup text uses the full width

### Requirement: Minimum control size
Every button, link styled as a button, tab, select and text field SHALL be at least 32px tall.

#### Scenario: Row actions
- **WHEN** a deposit row's Edit and Delete buttons are shown
- **THEN** each is at least 32px tall

#### Scenario: Class selector in a holdings row
- **WHEN** the class selector in a holdings row is shown
- **THEN** it is at least 32px tall
