# =============================================================================
# .zshrc — Workiva TPM MCP Edition
# Supports MCP servers for: Jira/Confluence, GitHub, Monday.com
# =============================================================================


# -----------------------------------------------------------------------------
# SSH Agent — Required for GitHub MCP authentication
# Without your SSH key loaded, GitHub MCP operations will fail silently.
# -----------------------------------------------------------------------------
echo "🔑 [SSH] Starting SSH agent and loading identity..."
eval "$(ssh-agent -s)"
for key in ~/.ssh/id_*; do
    [[ "$key" == *.pub ]] && continue
    ssh-add "$key" 2>/dev/null
done
if ssh-add -l &>/dev/null; then
    echo "✅ [SSH] Key(s) loaded: $(ssh-add -l | awk '{print $3}' | tr '\n' ' ')"
else
    echo "❌ [SSH] No keys loaded. GitHub MCP may not work."
fi

# GPG TTY — Required if Workiva enforces signed commits (blocks `git push` otherwise)
echo "🔐 [GPG] Setting GPG_TTY for signed commits..."
export GPG_TTY=$(tty)
if [ $? -eq 0 ]; then
    echo "✅ [GPG] GPG_TTY set."
else
    echo "❌ [GPG] Failed to set GPG_TTY. Signed commits may be blocked."
fi


# -----------------------------------------------------------------------------
# wk CLI — Required for Jira/Confluence & Monday.com MCP authentication
# Provisions the Workiva service tokens that MCP servers use to connect.
# NOTE: `wk login` is kept here to ensure tokens are fresh at shell startup.
#       If you find this too noisy, comment it out and run `wk login` manually
#       before starting your MCP session.
# -----------------------------------------------------------------------------
echo "🏢 [wk CLI] Configuring Workiva CLI and logging in..."
export PATH="$HOME/.wk/bin:$PATH"
source ~/.wk/profile
wk login
if [ $? -eq 0 ]; then
    echo "✅ [wk CLI] Logged in. Jira & Monday.com MCP tokens are fresh."
else
    echo "❌ [wk CLI] Login failed. Jira & Monday.com MCP may not authenticate."
fi


# -----------------------------------------------------------------------------
# PATH additions
# -----------------------------------------------------------------------------
echo "📂 [PATH] Adding /usr/local/sbin to PATH..."
export PATH="/usr/local/sbin:$PATH"
echo "✅ [PATH] Done."


# -----------------------------------------------------------------------------
# Editors — Cursor (primary IDEs for AI-assisted MCP workflows)
# Opens the current directory in your editor of choice.
# -----------------------------------------------------------------------------
echo "🖊️  [Editors] Loading editor aliases (cursor, finder)..."
alias cursor='open . -a /Applications/Cursor.app'
alias finder='open .'
echo "✅ [Editors] Aliases ready."


# -----------------------------------------------------------------------------
# Git helpers
# -----------------------------------------------------------------------------
echo "🌿 [Git] Loading Git helpers and aliases..."
alias cleanup="git branch --merged master | grep -v '* master' | xargs -n 1 git branch -d"

git_undo() {
    git reset HEAD~1
}
echo "✅ [Git] Git helpers ready."


# -----------------------------------------------------------------------------
# Git-aware prompt
# Shows: user.name@computer.name [master] ~ %
# Branch label is green when clean, red when there are uncommitted changes.
# -----------------------------------------------------------------------------
echo "💻 [Prompt] Configuring git-aware prompt..."
git_branch_prompt() {
    local branch
    branch=$(git symbolic-ref --short HEAD 2>/dev/null) || return
    if git diff --quiet && git diff --cached --quiet 2>/dev/null; then
        # Clean — green
        echo " \033[0;32m[$branch]\033[0m"
    else
        # Dirty — red
        echo " \033[0;31m[$branch]\033[0m"
    fi
}

export PROMPT='%n@%m$(git_branch_prompt) %1~ %# '
echo "✅ [Prompt] Git-aware prompt active."


# -----------------------------------------------------------------------------
# Navigation shortcuts
# -----------------------------------------------------------------------------
echo "🗺️  [Nav] Loading navigation shortcuts..."
alias ll="ls -al"
alias la="ls -a"


alias ..='cd ..'
alias ...='cd ../..'
alias .2='cd ../..'
alias .3='cd ../../..'
alias .4='cd ../../../..'
alias .5='cd ../../../../..'
alias .6='cd ../../../../../..'
echo "✅ [Nav] Navigation shortcuts ready."


echo ""
echo "🚀 Shell ready. Happy building."