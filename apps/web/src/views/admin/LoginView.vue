<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import BackButton from "../../components/BackButton.vue";
import { useSessionStore } from "../../stores/session";

const session = useSessionStore();
const router = useRouter();
const mode = ref<"sign-in" | "create">("sign-in");
const name = ref("");
const email = ref("jusantillan@thefork.com");
const password = ref("");
const showPassword = ref(false);
const error = ref("");
const submitting = ref(false);

function showSignIn(): void {
  mode.value = "sign-in";
  error.value = "";
}

function showCreate(): void {
  mode.value = "create";
  error.value = "";
  if (email.value === "jusantillan@thefork.com") {
    email.value = "";
  }
}

async function submit(): Promise<void> {
  error.value = "";
  submitting.value = true;
  try {
    if (mode.value === "create") {
      await session.register(name.value, email.value, password.value);
    } else {
      await session.login(email.value, password.value);
    }
    await router.push("/admin");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "The request could not be completed.";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <main class="min-h-screen bg-stone-50 text-stone-900">
    <div class="px-6 pt-6">
      <BackButton fallback="/" />
    </div>
    <form
      class="mx-auto flex min-h-[calc(100vh-4.5rem)] max-w-md flex-col justify-center px-6"
      @submit.prevent="submit"
    >
      <p class="text-sm font-medium tracking-wide text-stone-500">
        Admin
      </p>
      <h1 class="mt-3 text-4xl font-medium tracking-tight">
        {{ mode === "create" ? "Create a user" : "Sign in" }}
      </h1>
      <p class="mt-4 text-stone-600">
        {{
          mode === "create"
            ? "Create an account that can add TheFork brand files on this computer."
            : "Sign in to add TheFork brand files on this computer."
        }}
      </p>
      <label
        v-if="mode === 'create'"
        class="mt-8 text-sm font-medium"
        for="name"
      >
        Name
      </label>
      <input
        v-if="mode === 'create'"
        id="name"
        v-model="name"
        autocomplete="name"
        class="mt-2 w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
        type="text"
        required
      >
      <label
        class="text-sm font-medium"
        :class="mode === 'create' ? 'mt-4' : 'mt-8'"
        for="email"
      >
        Email
      </label>
      <input
        id="email"
        v-model="email"
        autocomplete="username"
        class="mt-2 w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
        type="email"
        required
      >
      <label
        class="mt-4 text-sm font-medium"
        for="password"
      >
        Password
      </label>
      <div class="relative mt-2">
        <input
          id="password"
          v-model="password"
          :autocomplete="mode === 'create' ? 'new-password' : 'current-password'"
          class="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 pr-20"
          :minlength="mode === 'create' ? 8 : 1"
          :type="showPassword ? 'text' : 'password'"
          required
        >
        <button
          class="absolute inset-y-1 right-1 rounded-lg px-3 text-sm font-medium text-mint"
          type="button"
          :aria-label="showPassword ? 'Hide password' : 'Show password'"
          :aria-pressed="showPassword"
          @click="showPassword = !showPassword"
        >
          {{ showPassword ? "Hide" : "Show" }}
        </button>
      </div>
      <p
        v-if="error"
        class="mt-4 text-sm text-red-700"
        role="alert"
      >
        {{ error }}
      </p>
      <button
        class="mt-6 rounded-full bg-pea px-5 py-2.5 text-sm font-bold tracking-tight text-squid disabled:opacity-60"
        :disabled="submitting"
        type="submit"
      >
        {{ mode === "create" ? "Create user" : "Continue" }}
      </button>
      <button
        class="mt-3 rounded-full border border-stone-300 px-5 py-2.5 text-sm font-medium"
        type="button"
        @click="mode === 'create' ? showSignIn() : showCreate()"
      >
        {{ mode === "create" ? "Back to sign in" : "Create a user" }}
      </button>
    </form>
  </main>
</template>
