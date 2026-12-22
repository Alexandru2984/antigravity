section .text
global fib
fib:
    push rbp
    mov rbp, rsp
    mov rcx, rdi
    mov rax, 0
    mov rsi, 1
    cmp rcx, 0
    je .done
    cmp rcx, 1
    je .one
.loop:
    mov rdx, rax
    add rdx, rsi
    mov rax, rsi
    mov rsi, rdx
    dec rcx
    cmp rcx, 1
    jg .loop
    mov rax, rsi
    jmp .done
.one:
    mov rax, 1
.done:
    pop rbp
    ret
