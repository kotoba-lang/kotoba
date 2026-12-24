# Form and event contract

`kotoba/shinkansen/form.kotoba` checks form input against a schema. `kotoba/shinkansen/actions.kotoba` checks events against a declaration. Both are pure Kotoba: they take documents, return documents and use no capability.

## Schema

```clojure
{:fields   {<field> {:type :string | :int | :number | :boolean | :enum   ; default :string
                     :required true | false                              ; default false
                     :min <bound> :max <bound>                           ; inclusive
                     :pattern :email | :digits | :slug                   ; :string only
                     :in ["a" "b"]                                       ; :enum only, required there
                     :message "text"}}
 :messages {<rule> "text"}}                                              ; optional
```

`:min` and `:max` are integers for `:int` and `:string` (length in characters) and any number for `:number`. Other types take no bounds.

`(form/schema-problems schema)` lists every break of this grammar as `[field problem]`, in the order of the schema. `:schema` stands for the schema itself:

`:no-fields`, `:unknown-key`, `:field-not-a-map`, `:unknown-type`, `:bad-bound`, `:unknown-pattern`, `:pattern-needs-string`, `:bad-choices`, `:bad-required`, `:bad-message`.

A schema with a problem never accepts input. `validate` answers `{:ok false :reason :invalid-schema :problems [..]}`.

## Validation

`(form/validate schema input)` answers one of:

```clojure
{:ok true  :values {:age 42}}
{:ok false :values {:age 7} :errors {:email [:pattern] :agree [:required]} :messages {:email "メールの形式" :agree "必須です"}}
```

- Text is converted to the type of its field. Spaces around a number are ignored.
- An absent value, `nil` or blank text is `:required` if the field is required, otherwise the field is left out.
- Text that does not have the type gives `[:type]` alone. Otherwise every broken rule is listed, in the order `:required`, `:min`, `:max`, `:pattern`, `:in`.
- A required `:boolean` must be true.
- Keys the schema does not name are dropped.
- The message is the field's own `:message`, then `:messages` for the first broken rule, then the Japanese default.
- The same schema and input always give the same document. Maps built from fields are in key order.

`field-attrs` returns the `aria-invalid` and `aria-describedby` attributes of a control, `error-id` the id of its error text, and `message` that text or `nil`.

## Events

```clojure
{:events {:signup {:validate <schema>} :clear {}}}
```

An event is `[id values]`. `(actions/validate-event declaration event)` answers `{:ok true}` or `{:ok false :reason .. :event-id ..}` with one of three reasons: `:undeclared-event`, `:invalid-declaration`, or `:validation-failed`, which also has `:errors` and `:messages`. `declaration-problems` lists what is wrong with a declaration.

This checks the shape of an event. It does not decide who may send it: that is `shinkansen.invoke`.

## Differences from `form.cljk` and `actions.cljk`

| Legacy | Here |
|---|---|
| `:pattern` is any regular expression | One of three names. Native Kotoba has no regular expressions. |
| `:validate` can be a function | Schemas only. Function parameters are not supported natively (E2105). |
| `event-validator` returns a function | `(event-valid? schema event)` |
| `actions/dispatch` builds the chain entry | Not ported: it takes `state-fn` and `cid-fn`. Call `validate-event`, then build the entry in the host. |
| `:in` is a set, on any type | A vector of strings, for `:enum` only |
| A mistake in a schema is ignored | The schema is refused |
| An event declared without a usable schema is accepted | `:invalid-declaration` |
| `:string` turns a number into text | `[:type]` |
| Integers of any length | At most 18 digits; longer text is `[:type]` |
| Decimal text of any length | At most 18 characters; longer text is `[:type]` |
| `:number` text becomes a float in every case | `"4"` becomes the integer `4`, `"4.5"` a float |
| Length counts UTF-16 units in JavaScript and on the JVM, so `😀` is 2 | Length counts code points, so `😀` is 1 |
| Blank text can contain any Unicode space | ASCII spaces only |
| `field-attrs` has an optional last argument | Pass `""` for no other description |

`form.cljk` and `actions.cljk` stay in place for the current host. Moving the browser host to these modules is KOTOBA-131.

## Test

[`test/native/form_test.kotoba`](../test/native/form_test.kotoba) holds the valid and invalid examples. It returns the number of failed checks:

```sh
amu run test/native/form_test.kotoba --source-path test/native --source-path kotoba   # 0
```

It needs only the [Amu macOS ARM64 preview](https://github.com/kotoba-lang/amu/releases/tag/v0.1.0-preview.1). The workflow `shinkansen-form-native.yml` runs it when these files change.
