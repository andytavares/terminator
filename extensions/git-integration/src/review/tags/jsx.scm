; Written for this app, not vendored: the upstream tags queries tag no JSX element.
; A capitalised element name is a component, so it is a reference; `div` is not.

(
  [
    (jsx_opening_element name: (identifier) @name)
    (jsx_self_closing_element name: (identifier) @name)
    (jsx_opening_element name: (member_expression property: (property_identifier) @name))
    (jsx_self_closing_element name: (member_expression property: (property_identifier) @name))
  ] @reference.render
  (#match? @name "^[A-Z]")
)
