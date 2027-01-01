# Spec Delta

## Purpose

Defines how the dashboard behaves while it is being used: what it remembers, how it is operated from the keyboard, and how it tells the user what happened after each action.

## ADDED Requirements

### Requirement: Selected view is kept in the address
The dashboard SHALL record the selected view in the page address, open on the view the address names, and follow the browser's Back and Forward buttons between views. An address naming no view, or an unknown one, SHALL open the holdings view.

#### Scenario: Reload keeps the view
- **WHEN** the user selects the History view and reloads the page
- **THEN** the History view is shown

#### Scenario: Back returns to the previous view
- **WHEN** the user goes from Holdings to Allocation and presses the browser's Back button
- **THEN** the Holdings view is shown

#### Scenario: Unknown view in the address
- **WHEN** the page is opened with an address naming a view that does not exist
- **THEN** the Holdings view is shown

### Requirement: Keyboard operation of view tabs
The view tabs SHALL be operable from the keyboard: Left and Right arrow keys move to and select the neighbouring tab, wrapping at the ends; Home and End select the first and last tab; and Tab moves focus from the selected tab into the view's content.

#### Scenario: Arrow keys
- **WHEN** focus is on the Holdings tab and the user presses the Right arrow key
- **THEN** the Allocation tab is selected and focused and its view is shown

#### Scenario: Wrapping
- **WHEN** focus is on the last tab and the user presses the Right arrow key
- **THEN** the first tab is selected and focused

#### Scenario: Home and End
- **WHEN** focus is on any tab and the user presses End
- **THEN** the last tab is selected and focused

### Requirement: Holdings sort and filters are remembered
The dashboard SHALL remember the holdings sort column, sort direction, source filter and type filter between visits on the same browser, and SHALL store nothing else about the portfolio in the browser.

#### Scenario: Sort survives a reload
- **WHEN** the user sorts holdings by profit / loss ascending and reloads the page
- **THEN** holdings are sorted by profit / loss ascending

#### Scenario: Remembered filter no longer applies
- **WHEN** a remembered source filter names a source that is not offered any more
- **THEN** the filter falls back to "All"

#### Scenario: Nothing sensitive is stored
- **WHEN** the browser's stored data for the dashboard is inspected
- **THEN** it holds only view preferences, with no holding names, amounts or account details

### Requirement: Search feedback
While a search is entered, the dashboard SHALL show a button that clears it, and the holdings and deposits views SHALL state how many rows match out of the total. When nothing matches, the empty message SHALL offer an action that clears the search.

#### Scenario: Match count
- **WHEN** the user searches "fund" and 2 of 7 holdings match
- **THEN** the holdings view states that 2 of 7 holdings are shown

#### Scenario: Clear button
- **WHEN** the user activates the clear button in the search field
- **THEN** the search is emptied, every row is shown again and focus stays in the search field

#### Scenario: No matches
- **WHEN** the search matches no holdings
- **THEN** the view says so and offers a "Clear search" action that restores the full list

### Requirement: In-page confirmation of destructive actions
Deleting a fixed deposit and disconnecting an account SHALL be confirmed within the page, beside the control that started it, naming what will be removed. No browser pop-up dialog SHALL be used. Cancelling, or pressing Escape, SHALL leave everything unchanged and return focus to the control that started it.

#### Scenario: Confirm a delete
- **WHEN** the user chooses Delete on a deposit and then confirms
- **THEN** the deposit is deleted

#### Scenario: Cancel a delete
- **WHEN** the user chooses Delete on a deposit and then cancels
- **THEN** the deposit remains and focus returns to its Delete button

#### Scenario: Escape cancels
- **WHEN** a confirmation is showing and the user presses Escape
- **THEN** the confirmation closes and nothing is deleted

#### Scenario: Disconnect names the consequence
- **WHEN** the user chooses Disconnect on an account
- **THEN** the confirmation states that the account's holdings will be removed from the tracker

### Requirement: Outcome message after every action
After a refresh, an added, edited or deleted deposit, a disconnected account, or a changed holding class, the dashboard SHALL show a short message stating the outcome, announced to assistive technology. Success messages SHALL disappear on their own; failure messages SHALL stay until dismissed or until the action next succeeds.

#### Scenario: Deposit added
- **WHEN** the user saves a new deposit and the save succeeds
- **THEN** a message states that the deposit was added

#### Scenario: Refresh fails
- **WHEN** the user refreshes and the refresh fails
- **THEN** a message states that the refresh failed and why, and stays visible

#### Scenario: Success message clears
- **WHEN** a success message has been shown for several seconds
- **THEN** it is removed without the user acting

### Requirement: Loading placeholder
Before the first data arrives, the dashboard SHALL show a placeholder with the shape of the summary and the selected view, marked as busy for assistive technology. If the connection to the tracker cannot be made, the placeholder SHALL be replaced by a message saying so.

#### Scenario: First load
- **WHEN** the page has opened and no data has arrived yet
- **THEN** a placeholder of the summary and view is shown in place of figures

#### Scenario: Tracker not reachable
- **WHEN** the page cannot connect to the tracker
- **THEN** a message says the tracker cannot be reached

### Requirement: Form errors beside their field
When the deposit form is submitted with invalid values, each error SHALL be shown beside the field it concerns and linked to it for assistive technology, and focus SHALL move to the first invalid field. Values already entered SHALL be kept.

#### Scenario: Maturity before start
- **WHEN** the user submits a deposit whose maturity date is not after its start date
- **THEN** the error is shown beside the maturity date field, focus moves to that field, and the other entered values remain

#### Scenario: Several errors
- **WHEN** the user submits with an empty bank and a principal of zero
- **THEN** each field shows its own error and focus moves to the bank field

#### Scenario: Server rejects the deposit
- **WHEN** the tracker rejects a submitted deposit
- **THEN** the tracker's message is shown in the form and the entered values remain

### Requirement: Price freshness beside the summary
The summary SHALL state when prices were last updated, as relative time that keeps itself current while the page is open, with the exact time available on hover or focus.

#### Scenario: Recently updated
- **WHEN** prices were last updated two minutes ago
- **THEN** the summary states that prices were updated 2 minutes ago

#### Scenario: Never updated
- **WHEN** no prices have been fetched yet
- **THEN** the summary states that prices have not been updated yet
