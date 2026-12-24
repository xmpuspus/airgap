# Bring your own documents

Two commands turn your documents into records that the app loads. Both read CSV, Markdown, text, HTML,
PDF, and `https` pages.

| Command             | Use it when                                                   |
| ------------------- | ------------------------------------------------------------- |
| `npm run kb:import` | You have the files and want one command                       |
| `npm run kb:studio` | You want to try questions on the records before you save them |

## Import files with one command

```bash
npm run kb:import -- returns.md https://example.com/delivery prices.csv --replace
```

`--replace` removes the documents that are in the app now, such as the sample telecom records. Without
it, the command keeps them and adds the new records.

- A CSV row takes the place of an old record with the same ID.
- If you import a changed document again, its new sections replace all its old ones.
- A document never changes a record that you wrote by hand, also when that record cites the document.
- Two pages can have the same name and the same heading. The command keeps both records, in one file.
- The file name or the address tells the command which document it is. Rename one of two different files with the same name.
- A JSON file that does not hold records, such as a configuration, stays as it is.

The command checks every record before it changes a file. Then it writes one JSON file for each
document to `src/knowledge/` and rebuilds the file list, so the app loads all of them at its next
start.

### Each heading becomes a record

A Markdown file, a web page, or a PDF can hold many topics. The importer starts a new record at each
heading, so an answer shows one topic. It splits a section over 1,500 characters between paragraphs.

- The title has the heading and the heading above it, for example `Billing: Late fee`.
- The keywords come from the headings. Add words that your customers use.
- The importer stores the file name or address as the source.

To read a PDF, install `pdftotext` from the poppler package. The importer does not find headings in a
PDF, so a long PDF becomes numbered parts. It stops with a message when a PDF is a scan.

Read each record before you ship it. The importer copies text and does not check that it is true.

### A CSV file gives you full control

Use this header. Upper and lower case both work.

```
id,category,title,content,keywords,tags
```

Separate the values in `keywords` and `tags` with semicolons, for example `plan;data;promo`. A quoted
field can contain commas and line breaks.

## Try questions first with KB Studio

```
$ npm run kb:studio
KB Studio Lite

== 1. Pick a document ==
File (CSV, Markdown, text, HTML or PDF) or https address: library.md
Read 2 records and skipped 0.

== 2. Validate ==
All rows pass schema validation.

== 3. Preview MiniSearch hits ==
Try a query (blank to skip): late book
  [library] Library hours: Fines  (score 5.18)
Try a query (blank to skip):

== 4. Export to industry KB ==
Where do these records go?
  1. This app (src/knowledge)
  2. The airline template
  ...
Choose [1-10], or press Enter for 1:
src/knowledge has 7 files: faq.json, payments.json, plans.json, ...
Replace them (r), add to them (a), or stop (Enter)? r
Saved 2 record(s) to src/knowledge.
Updated the file list. The app loads these records at its next start. Done.
```

If you choose a template, the studio can also run the question checks of that template.

To check the records that are in the app, run `npm run kb:validate`.

## Get a warning before a dated record expires

Some facts are true only until a date. Put that date in the record's `metadata` as `reviewBy` or
`validTo`, in the form `2027-01-31`. This command lists each record that is within 14 days of its date,
and it exits with 1 if it finds one.

```bash
npm run kb:due
npm run kb:due -- --days 30
```

## Undo a change to the documents

Look at the change first, then restore only that folder.

```
git diff -- src/knowledge
git restore --source=HEAD -- src/knowledge
```

## Use the parsers in your own scripts

```js
const {csvToDocs, validateDocs, splitByCategory, exportToDir} = require('./scripts/lib/kb');
const {markdownToDocs, readDocument} = require('./scripts/lib/documents');
```
