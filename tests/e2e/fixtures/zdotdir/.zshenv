# Sourced for every zsh invocation (login, interactive, or not). e2eEnv()
# points ZDOTDIR here so the app's terminals never read the developer's real
# ~/.zshenv, which can itself mutate PATH before .zprofile/.zshrc get a chance
# to prepend the claude stub dir.

# Debian and Ubuntu's /etc/zsh/zshrc runs compinit in every interactive shell.
# Where an fpath directory is writable by others, as on the CI runner, it asks
# a y/n question that eats the first key a spec types.
skip_global_compinit=1
