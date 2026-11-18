class ApiError(Exception):
    """An error that is returned in the contract's error format."""

    def __init__(self, status: int, code: str, message: str, details: list[str] | None = None):
        self.status = status
        self.code = code
        self.message = message
        self.details = details